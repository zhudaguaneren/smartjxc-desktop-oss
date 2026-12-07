import Decimal from 'decimal.js';
import type { LegacySalesPurchaseCostLink } from './legacySalesPurchaseBackupLinks';
import { resolveHistoricalCostPurchaseSources } from '../../../shared/contracts/linked-sales-cost.runtime.js';
import { Op, type Transaction } from 'sequelize';
import { PurchaseItem, PurchaseOrder, SalesItem, SalesOrder } from '../models';
import { readRetiredSalesPurchaseLinks } from './purchase/retiredPurchaseReferenceProbe';
import {
  FINANCIAL_PURCHASE_ORDER_STATUSES,
  FINANCIAL_SALES_ORDER_STATUSES,
} from '../utils/financeRecognition';
import { normalizeTransactionLockIds } from '../utils/transactionLockOrder';
import {
  buildSalesItemCostKey,
  prepareLinkedSalesFallbackCostLookup,
  resolveSalesItemConfirmedCost,
} from './salesCostLookupService';

const BATCH_SIZE = 200;
const financialStatuses = new Set<string>(FINANCIAL_SALES_ORDER_STATUSES);
type RestoredSalesOrder = SalesOrder & { items?: SalesItem[] };

const hasVacantEvidence = (item: SalesItem): boolean =>
  item.historicalLinkedCostAmount === null && item.historicalLinkedCostQuantity === null;
const eligible = (order: SalesOrder): boolean =>
  order.orderType === 'standard' &&
  (financialStatuses.has(order.status) ||
    (order.status === 'in_progress' && !order.needSplitDelivery));

type IdentifiedCostLink = LegacySalesPurchaseCostLink & { id: number };
const hasLegacyIdentity = (link: LegacySalesPurchaseCostLink): link is IdentifiedCostLink =>
  link.id !== null;

/** 普通记录已在同一事务落库。合并只处理已确认实际完整插入的候选。 */
export async function materializeRestoredHistoricalSalesCosts(
  salesOrders: readonly Record<string, unknown>[],
  links: readonly LegacySalesPurchaseCostLink[],
  transaction: Transaction,
  mergePlans?: ReadonlyMap<number, LegacyMergePlan>,
): Promise<void> {
  const linkedOrderIds = new Set(links.map((link) => link.salesOrderId));
  const expectedOrderNos = new Map<number, string>();
  for (const order of salesOrders) {
    const id = Number(order?.id);
    if (
      linkedOrderIds.has(id) &&
      (!mergePlans || mergePlans.has(id)) &&
      typeof order.orderNo === 'string' &&
      order.orderNo.trim() !== ''
    ) {
      expectedOrderNos.set(id, order.orderNo);
    }
  }
  const orderIds = normalizeTransactionLockIds([...expectedOrderNos.keys()]);
  let overwriteCost: Awaited<ReturnType<typeof loadOverwriteCost>> | undefined;

  for (let offset = 0; offset < orderIds.length; offset += BATCH_SIZE) {
    const batchIds = orderIds.slice(offset, offset + BATCH_SIZE);
    const orders = (await SalesOrder.findAll({
      where: { id: batchIds },
      attributes: ['id', 'orderNo', 'orderType', 'status', 'needSplitDelivery'],
      include: [
        {
          model: SalesItem,
          as: 'items',
          attributes: [
            'id',
            'orderId',
            'productId',
            'quantity',
            'returnedQty',
            'snapshot_cost_price',
            'outboundCostAmount',
            'outboundCostQuantity',
            'historicalLinkedCostAmount',
            'historicalLinkedCostQuantity',
          ],
        },
      ],
      order: [
        ['id', 'ASC'],
        [{ model: SalesItem, as: 'items' }, 'id', 'ASC'],
      ],
      transaction,
    })) as RestoredSalesOrder[];
    if (
      orders.length !== batchIds.length ||
      orders.some((order) => expectedOrderNos.get(order.id) !== order.orderNo)
    ) {
      throw new Error('恢复销售明细的历史关联成本归属已变化');
    }

    const candidates = orders.filter(
      (order) => eligible(order) && order.items?.some(hasVacantEvidence),
    );
    if (!mergePlans && candidates.length && !overwriteCost) {
      // 超出旧 SQL INT 的标识仅供同次覆盖归集，不与任一实际旧主键或普通单据混用。
      const overwriteLinks = links.map((link, index) => ({
        ...link,
        id: link.id ?? 2_147_483_648 + index,
      }));
      overwriteCost = await loadOverwriteCost(overwriteLinks, transaction);
    }
    const canWrite = (item: SalesItem) =>
      hasVacantEvidence(item) && !overwriteCost?.unsafeSalesGroups.has(itemGroup(item));
    const eligibleOrders = candidates.filter((order) => order.items?.some(canWrite));
    if (eligibleOrders.length === 0 && !mergePlans) continue;
    const { originalCostAmounts } = mergePlans
      ? await loadClosedMergeCosts(eligibleOrders, mergePlans, transaction)
      : overwriteCost!.resolve(eligibleOrders);
    let writtenMergedRows = 0;
    for (const order of eligibleOrders) {
      for (const item of order.items ?? []) {
        if (!canWrite(item)) continue;
        const key = buildSalesItemCostKey(order.id, item);
        const expectedAmount = mergePlans?.get(order.id)?.amounts.get(key);
        if (mergePlans && expectedAmount === undefined) continue;
        const amount = originalCostAmounts.get(key);
        if (expectedAmount !== undefined && amount !== expectedAmount) {
          throw new Error('合并销售明细的历史关联成本实际来源已变化');
        }
        if (amount === undefined) continue;
        const [updated] = await SalesItem.update(
          { historicalLinkedCostAmount: amount, historicalLinkedCostQuantity: item.quantity },
          {
            where: {
              id: item.id,
              orderId: order.id,
              productId: item.productId,
              quantity: item.quantity,
              historicalLinkedCostAmount: null,
              historicalLinkedCostQuantity: null,
            },
            transaction,
            silent: true,
          },
        );
        if (updated !== 1) throw new Error('恢复销售明细的历史关联成本写入时记录已变化');
        if (mergePlans) writtenMergedRows++;
      }
    }
    if (
      mergePlans &&
      writtenMergedRows !==
        batchIds.reduce((count, id) => count + (mergePlans.get(id)?.amounts.size ?? 0), 0)
    ) {
      throw new Error('合并销售明细的历史关联成本实际来源已变化');
    }
  }
}

const graphBuckets = ['salesOrders', 'salesItems', 'purchaseOrders', 'purchaseItems'] as const;
type GraphBucket = (typeof graphBuckets)[number];
type GraphData = Partial<Record<GraphBucket, readonly Record<string, unknown>[]>>;
export type HistoricalCostInsertedRows = Partial<Record<GraphBucket, Set<number>>>;

type LegacyMergePlan = {
  orderId: number;
  amounts: Map<string, string>;
  required: Record<GraphBucket, number[]>;
  links: IdentifiedCostLink[];
};

const productGroup = (orderId: unknown, productId: unknown) =>
  `${Number(orderId)}:${Number(productId)}`;
const salesGroup = (row: LegacySalesPurchaseCostLink) =>
  productGroup(row.salesOrderId, row.productId);
const purchaseGroup = (row: LegacySalesPurchaseCostLink) =>
  productGroup(row.purchaseOrderId, row.productId);
const itemGroup = (row: SalesItem | PurchaseItem) => productGroup(row.orderId, row.productId);
const linkGroupIdentity = (row: LegacySalesPurchaseCostLink) =>
  [row.salesOrderId, row.purchaseOrderId, row.productId, row.quantity].map(Number).join(':');
const sameEndpoint = (left: unknown, right: unknown) =>
  left == null ? right == null : right != null && Number(left) === Number(right);
const canBeSameLegacyEndpoint = (left: unknown, right: unknown) =>
  left == null || right == null || sameEndpoint(left, right);
const financialPurchases = new Set<string>(FINANCIAL_PURCHASE_ORDER_STATUSES);
const sameSourcePrice = (left: unknown, right: unknown): boolean => {
  if (left == null || right == null) return left == null && right == null;
  try {
    return new Decimal(String(left)).eq(String(right));
  } catch {
    return false;
  }
};

function groupRows<Row, Key>(rows: readonly Row[], keyOf: (row: Row) => Key): Map<Key, Row[]> {
  const grouped = new Map<Key, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = grouped.get(key);
    if (group) group.push(row);
    else grouped.set(key, [row]);
  }
  return grouped;
}

async function readCostRows<Key, Row extends { id: number }>(
  keys: readonly Key[],
  read: (batch: Key[]) => Promise<Row[]>,
  rows = new Map<number, Row>(),
): Promise<Map<number, Row>> {
  for (let offset = 0; offset < keys.length; offset += BATCH_SIZE) {
    for (const row of await read(keys.slice(offset, offset + BATCH_SIZE))) rows.set(row.id, row);
  }
  return rows;
}

const groupWhere = (
  groups: readonly string[],
  orderField: 'salesOrderId' | 'purchaseOrderId' | 'orderId',
) => ({
  [Op.or]: groups.map((group) => {
    const [orderId, productId] = group.split(':').map(Number);
    return { [orderField]: orderId, productId };
  }),
});

const costReferenceGroups = (groups: readonly string[]) =>
  groups.map((group) => {
    const [orderId, productId] = group.split(':');
    return { orderId: Number(orderId), productId: Number(productId) };
  });

const isPositiveId = (id: number): boolean => Number.isSafeInteger(id) && id > 0;

async function loadOverwriteCost(links: readonly IdentifiedCostLink[], transaction: Transaction) {
  const linksByPurchase = groupRows(links, purchaseGroup);
  const linksBySale = groupRows(links, (link) => link.salesOrderId);
  const purchaseGroups = [...linksByPurchase.keys()];
  const unsafeSalesGroups = new Set<string>();
  const confirmedSources: PurchaseItem[] = [];

  for (let offset = 0; offset < purchaseGroups.length; offset += BATCH_SIZE) {
    const batch = purchaseGroups.slice(offset, offset + BATCH_SIZE);
    const sources = await PurchaseItem.findAll({
      where: groupWhere(batch, 'orderId'),
      attributes: ['id', 'orderId', 'productId', 'price', 'quantity'],
      include: [
        {
          model: PurchaseOrder,
          as: 'order',
          attributes: ['id'],
          required: false,
          where: { status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] } },
        },
      ],
      transaction,
    });
    // 容量看整个已落地采购组，只有财务已确认的实际采购行可以计价。
    const batchLinks = batch.flatMap((group) => linksByPurchase.get(group) ?? []);
    const unsafe = resolveHistoricalCostPurchaseSources(batchLinks, sources).unsafeSalesGroups;
    for (const group of unsafe) unsafeSalesGroups.add(group);
    for (const source of sources) {
      if (source.get('order')) confirmedSources.push(source);
    }
  }

  const sourcesByPurchase = groupRows(confirmedSources, itemGroup);
  return {
    unsafeSalesGroups,
    resolve(orders: readonly RestoredSalesOrder[]) {
      const lookup = prepareLinkedSalesFallbackCostLookup(orders);
      const productIds = new Set(lookup.productIds);
      const salesLinks = lookup.salesOrderIds
        .flatMap((id) => linksBySale.get(id) ?? [])
        .filter((link) => productIds.has(link.productId));
      const groups = new Set(salesLinks.map(purchaseGroup));
      return lookup.resolve(
        salesLinks,
        [...groups].flatMap((group) => sourcesByPurchase.get(group) ?? []),
      );
    },
  };
}

async function loadClosedMergeCosts(
  orders: readonly RestoredSalesOrder[],
  plans: ReadonlyMap<number, LegacyMergePlan>,
  transaction: Transaction,
) {
  const activePlans = orders.map((order) => plans.get(order.id)!);
  const links = activePlans.flatMap((plan) => plan.links);
  const sourceIds = new Set(activePlans.flatMap((plan) => plan.required.purchaseItems));
  const sources = await readCostRows([...sourceIds], (ids) =>
    PurchaseItem.findAll({
      where: { id: ids },
      attributes: ['id', 'orderId', 'productId', 'price', 'quantity'],
      include: [
        {
          model: PurchaseOrder,
          as: 'order',
          required: true,
          attributes: [],
          where: { status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] } },
        },
      ],
      raw: true,
      transaction,
    }),
  );
  const lookup = prepareLinkedSalesFallbackCostLookup(orders);
  return lookup.resolve(links, [...sources.values()]);
}

export async function planLegacyHistoricalCostMerge(
  data: GraphData,
  parsedLinks: readonly LegacySalesPurchaseCostLink[],
  currentSales: readonly SalesOrder[],
  currentPurchases: readonly PurchaseOrder[],
  transaction: Transaction,
): Promise<LegacyMergePlan[] | null> {
  const salesOrders = (data.salesOrders ?? []) as unknown as SalesOrder[];
  const salesItems = (data.salesItems ?? []) as unknown as SalesItem[];
  const links = parsedLinks.filter(hasLegacyIdentity);
  if (links.length !== parsedLinks.length) return [];
  const purchases = (data.purchaseOrders ?? []) as unknown as PurchaseOrder[];
  const purchaseItems = (data.purchaseItems ?? []) as unknown as PurchaseItem[];
  // 原合并仍可处理部分旧文件的自增或重复主键，这类记录无法证明逐行落库身份。
  for (const rows of [salesOrders, salesItems, purchases, purchaseItems]) {
    const ids = rows.map((row) => Number(row?.id));
    if (!ids.every(isPositiveId) || new Set(ids).size !== ids.length) return [];
  }

  const salesItemsByOrder = groupRows(salesItems, (row) => Number(row.orderId));
  const { sourceByLinkId, unsafeSalesGroups } = resolveHistoricalCostPurchaseSources(
    links,
    purchaseItems,
  );
  const confirmed = new Set(
    purchases.filter((row) => financialPurchases.has(row.status)).map((row) => Number(row.id)),
  );
  const lookup = prepareLinkedSalesFallbackCostLookup(
    salesOrders.filter(eligible).map((order) => ({
      id: Number(order.id),
      orderType: order.orderType,
      needSplitDelivery: order.needSplitDelivery,
      items: salesItemsByOrder.get(Number(order.id)),
    })),
  );
  // 文件归集只确定候选，持久值须由规范旧边和本次实际落库的普通行复核。
  const fileCosts = lookup.resolve(
    links,
    purchaseItems.filter((row) => confirmed.has(Number(row.orderId))),
  ).originalCostAmounts;
  const candidates = salesItems.filter(
    (row) =>
      row.historicalLinkedCostAmount == null &&
      row.historicalLinkedCostQuantity == null &&
      !unsafeSalesGroups.has(itemGroup(row)) &&
      fileCosts.has(buildSalesItemCostKey(Number(row.orderId), row)),
  );
  if (!candidates.length) return [];

  const salesById = new Map(currentSales.map((row) => [row.id, row]));
  const purchaseById = new Map(currentPurchases.map((row) => [row.id, row]));
  const candidateOrderIds = new Set(candidates.map((row) => Number(row.orderId)));
  if (
    salesOrders.some((row) => {
      const current = salesById.get(Number(row.id));
      return candidateOrderIds.has(Number(row.id)) && current && current.orderNo !== row.orderNo;
    })
  )
    return null;

  const currentItems = await readCostRows(
    candidates.map((row) => Number(row.id)),
    (ids) => SalesItem.findAll({ where: { id: ids }, raw: true, transaction }),
  );
  const active: SalesItem[] = [];
  for (const row of candidates) {
    const current = currentItems.get(Number(row.id));
    if (
      current &&
      (current.orderId !== Number(row.orderId) ||
        current.productId !== Number(row.productId) ||
        current.quantity !== Number(row.quantity))
    ) {
      return null;
    }
    if (
      current &&
      resolveSalesItemConfirmedCost(
        current.orderId,
        current,
        new Map(),
        salesById.get(current.orderId)?.needSplitDelivery,
      ).originalCostAmount !== null
    )
      continue;
    active.push(row);
  }
  if (!active.length) return [];

  const salesGroups = new Set(active.map(itemGroup));
  const scopedLinks = links.filter((row) => salesGroups.has(salesGroup(row)));
  const incomingLinks = new Map(scopedLinks.map((row) => [Number(row.id), row]));
  const currentLinks = await readCostRows([...incomingLinks.keys()], (ids) =>
    readRetiredSalesPurchaseLinks({ kind: 'ids', ids }, transaction),
  );
  await readCostRows(
    [...salesGroups],
    (groups) =>
      readRetiredSalesPurchaseLinks(
        { kind: 'sales-groups', groups: costReferenceGroups(groups) },
        transaction,
      ),
    currentLinks,
  );
  const deferredGroups = new Set<string>();
  for (const row of currentLinks.values()) {
    const source = incomingLinks.get(row.id);
    if (!source) continue;
    if (
      linkGroupIdentity(source) !== linkGroupIdentity(row) ||
      !canBeSameLegacyEndpoint(source.salesItemId, row.salesItemId) ||
      !canBeSameLegacyEndpoint(source.purchaseItemId, row.purchaseItemId)
    )
      return null;
    if (
      !sameEndpoint(source.salesItemId, row.salesItemId) ||
      !sameEndpoint(source.purchaseItemId, row.purchaseItemId)
    ) {
      // 原迁移可能已补齐旧 NULL 明细号���先识别待定组，再比较其余组的额外边。
      deferredGroups.add(salesGroup(row));
    }
  }
  for (const row of currentLinks.values()) {
    if (!incomingLinks.has(row.id) && !deferredGroups.has(salesGroup(row))) return null;
  }

  const activeLinks = scopedLinks.filter((row) => !deferredGroups.has(salesGroup(row)));
  if (!activeLinks.length) return [];
  const purchaseIds = new Set(activeLinks.map((row) => Number(row.purchaseOrderId)));
  if (
    purchases.some((row) => {
      const current = purchaseById.get(Number(row.id));
      return (
        purchaseIds.has(Number(row.id)) &&
        current &&
        (current.orderNo !== row.orderNo ||
          financialPurchases.has(current.status) !== confirmed.has(Number(row.id)))
      );
    })
  )
    return null;

  const unresolvedGroups = new Set(
    activeLinks.filter((row) => row.purchaseItemId == null).map(purchaseGroup),
  );
  const expectedSources = new Map<number, PurchaseItem>();
  for (const link of activeLinks) {
    const source = sourceByLinkId.get(Number(link.id));
    if (source) expectedSources.set(Number(source.id), source);
  }
  const actualSources = await readCostRows([...expectedSources.keys()], (ids) =>
    PurchaseItem.findAll({ where: { id: ids }, raw: true, transaction }),
  );
  await readCostRows(
    [...unresolvedGroups],
    (groups) =>
      PurchaseItem.findAll({ where: groupWhere(groups, 'orderId'), raw: true, transaction }),
    actualSources,
  );
  for (const row of actualSources.values()) {
    const source = expectedSources.get(row.id);
    if (
      !source ||
      row.orderId !== Number(source.orderId) ||
      row.productId !== Number(source.productId) ||
      row.quantity !== Number(source.quantity) ||
      !sameSourcePrice(row.price, source.price)
    )
      return null;
  }

  // 新采购头在目标库若仍有旧悬空关系，无法证明来源全部来自本次插入。
  const freshGroups = new Set(
    activeLinks
      .filter(
        (row) =>
          !salesById.has(Number(row.salesOrderId)) &&
          !purchaseById.has(Number(row.purchaseOrderId)),
      )
      .map(purchaseGroup),
  );
  const retainedLinks = await readCostRows([...freshGroups], (groups) =>
    readRetiredSalesPurchaseLinks(
      { kind: 'purchase-groups', groups: costReferenceGroups(groups) },
      transaction,
    ),
  );
  const retainedPurchaseGroups = new Set([...retainedLinks.values()].map(purchaseGroup));
  for (const link of activeLinks) {
    if (retainedPurchaseGroups.has(purchaseGroup(link))) deferredGroups.add(salesGroup(link));
  }

  const activeByOrder = groupRows(
    active.filter((row) => !deferredGroups.has(itemGroup(row))),
    (row) => Number(row.orderId),
  );
  const linksByOrder = groupRows(
    activeLinks.filter((row) => !deferredGroups.has(salesGroup(row))),
    (row) => Number(row.salesOrderId),
  );
  return [...activeByOrder].map(([orderId, rows]) => {
    const orderLinks = linksByOrder.get(orderId) ?? [];
    const sourceHeads = new Set<number>();
    const sourceItems = new Set<number>();
    for (const link of orderLinks) {
      sourceHeads.add(Number(link.purchaseOrderId));
      const source = sourceByLinkId.get(Number(link.id));
      if (source) sourceItems.add(Number(source.id));
    }
    return {
      orderId,
      amounts: new Map(
        rows.map((row) => {
          const key = buildSalesItemCostKey(orderId, row);
          return [key, fileCosts.get(key)!];
        }),
      ),
      links: orderLinks,
      required: {
        salesOrders: [orderId],
        salesItems: (salesItemsByOrder.get(orderId) ?? []).map((row) => Number(row.id)),
        purchaseOrders: [...sourceHeads],
        purchaseItems: [...sourceItems],
      },
    };
  });
}

export const closedLegacyMergePlans = (
  plan: readonly LegacyMergePlan[],
  inserted: HistoricalCostInsertedRows,
): Map<number, LegacyMergePlan> =>
  new Map(
    plan
      .filter(({ required }) =>
        graphBuckets.every((bucket) => required[bucket].every((id) => inserted[bucket]?.has(id))),
      )
      .map((row) => [row.orderId, row]),
  );
