import Decimal from 'decimal.js';
import { isDeepStrictEqual } from 'node:util';

const { STOCKTAKE_STATUSES, MAX_STOCKTAKE_ITEMS } =
  require('../../../shared/contracts/stocktake.runtime.js') as typeof import('../../../shared/contracts/stocktake.runtime');

type RecordData = Record<string, unknown>;
type Validation = { ok: true } | { ok: false; reason: string };
type StocktakeBackupInput = {
  stocktakes: unknown;
  stocktakeItems: unknown;
  products: unknown;
  users: unknown;
};
const MAX_INT = 2147483647;
const isRecord = (value: unknown): value is RecordData =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isInteger = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= MAX_INT;
const isId = (value: unknown): value is number => isInteger(value, 1);
const isDate = (value: unknown): boolean =>
  (typeof value === 'string' || value instanceof Date) &&
  Number.isFinite(new Date(value).getTime());
const optionalDate = (value: unknown): boolean => value == null || isDate(value);
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const optionalText = (value: unknown, max: number): boolean =>
  value == null || (typeof value === 'string' && value.length <= max);
const decimal = (value: unknown, limit: string, signed = true): Decimal | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  try {
    const result = new Decimal(value);
    return result.isFinite() &&
      result.decimalPlaces() <= 2 &&
      result.abs().lt(limit) &&
      (signed || !result.isNegative())
      ? result
      : null;
  } catch {
    return null;
  }
};
const fail = (reason: string): Validation => ({ ok: false, reason: `盘点备份${reason}` });

export function validateStocktakeBackupRecords(input: StocktakeBackupInput): Validation {
  if (Object.values(input).some((rows) => !Array.isArray(rows))) return fail('数据格式不正确');
  const userIds = new Set(
    (input.users as RecordData[]).filter(isRecord).map((row) => Number(row.id)),
  );
  const productIds = new Set(
    (input.products as RecordData[]).filter(isRecord).map((row) => Number(row.id)),
  );
  const hasUser = (value: unknown, nullable = true) =>
    nullable && value == null ? true : isId(value) && userIds.has(value);
  const heads = new Map<number, RecordData>();
  const orderNos = new Set<string>();
  const groups = new Map<number, RecordData[]>();
  for (const head of input.stocktakes as unknown[]) {
    if (
      !isRecord(head) ||
      !isId(head.id) ||
      !isText(head.orderNo, 50) ||
      !isText(head.title, 100) ||
      !STOCKTAKE_STATUSES.some((status) => status === head.status) ||
      !isInteger(head.version) ||
      !isInteger(head.totalDifferenceQty, -MAX_INT) ||
      !decimal(head.totalDifferenceAmount, '10000000000000000') ||
      !optionalText(head.remark, 65535) ||
      !optionalText(head.reviewRemark, 65535) ||
      !isDate(head.createdAt) ||
      !isDate(head.updatedAt) ||
      !optionalDate(head.submittedAt) ||
      !optionalDate(head.approvedAt)
    )
      return fail('单据字段或状态不正确');
    if (!hasUser(head.createdBy, false) || !hasUser(head.submittedBy) || !hasUser(head.approvedBy))
      return fail(`单据 ${head.id} 引用的用户不存在`);
    if (heads.has(head.id) || orderNos.has(head.orderNo))
      return fail(`单据 ${head.id} 存在重复主键或单号`);
    if (['pending', 'confirmed'].includes(String(head.status)) && !isDate(head.submittedAt))
      return fail(`单据 ${head.id} 缺少提交时间`);
    if (head.status === 'confirmed' && !isDate(head.approvedAt))
      return fail(`单据 ${head.id} 缺少入账时间`);
    if (
      head.status !== 'confirmed' &&
      (head.approvedAt != null ||
        head.approvedBy != null ||
        head.totalDifferenceQty !== 0 ||
        !new Decimal(head.totalDifferenceAmount as Decimal.Value).isZero())
    )
      return fail(`单据 ${head.id} 未入账却携带入账结果`);
    heads.set(head.id, head);
    orderNos.add(head.orderNo);
    groups.set(head.id, []);
  }
  const itemIds = new Set<number>();
  const pairs = new Set<string>();
  const activeProducts = new Set<number>();
  for (const item of input.stocktakeItems as unknown[]) {
    if (
      !isRecord(item) ||
      !isId(item.id) ||
      !isId(item.stocktakeId) ||
      !isId(item.productId) ||
      !isText(item.productCode, 50) ||
      !isText(item.productName, 200) ||
      !optionalText(item.unit, 20) ||
      !isInteger(item.bookQty, -MAX_INT) ||
      !isInteger(item.snapshotLogId) ||
      !(item.countedQty === null || isInteger(item.countedQty)) ||
      !optionalText(item.reason, 500) ||
      !optionalDate(item.countedAt) ||
      !isDate(item.createdAt) ||
      !isDate(item.updatedAt)
    )
      return fail('明细字段或数量不正确');
    const head = heads.get(item.stocktakeId);
    if (!head || !productIds.has(item.productId))
      return fail(`明细 ${item.id} 引用的盘点单或商品不存在`);
    if (!hasUser(item.countedBy)) return fail(`明细 ${item.id} 引用的录入人不存在`);
    const pair = `${item.stocktakeId}:${item.productId}`;
    if (itemIds.has(item.id) || pairs.has(pair)) return fail(`明细 ${item.id} 存在重复主键或商品`);
    itemIds.add(item.id);
    pairs.add(pair);
    if (['draft', 'pending'].includes(String(head.status))) {
      if (activeProducts.has(item.productId))
        return fail(`商品 ${item.productId} 存在重叠的活动盘点`);
      activeProducts.add(item.productId);
    }
    if (item.countedQty === null && (item.countedAt != null || item.countedBy != null))
      return fail(`明细 ${item.id} 未盘却携带实盘时点`);
    if (item.countedQty !== null && !isDate(item.countedAt))
      return fail(`明细 ${item.id} 缺少实盘时点`);
    if (
      ['pending', 'confirmed'].includes(String(head.status)) &&
      (item.countedQty === null || (item.countedQty !== item.bookQty && !isText(item.reason, 500)))
    )
      return fail(`明细 ${item.id} 缺少实盘或差异原因`);
    if (head.status === 'confirmed') {
      const cost = decimal(item.unitCost, '100000000', false);
      const amount = decimal(item.differenceAmount, '10000000000000000');
      if (
        !cost ||
        !amount ||
        !isInteger(item.appliedBeforeQty, -MAX_INT) ||
        !isInteger(item.appliedAfterQty)
      )
        return fail(`明细 ${item.id} 入账数量或金额不正确`);
      const difference = (item.countedQty as number) - item.bookQty;
      if (
        !isInteger(difference, -MAX_INT) ||
        item.appliedAfterQty - item.appliedBeforeQty !== difference ||
        !cost.mul(difference).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).eq(amount)
      )
        return fail(`明细 ${item.id} 入账差额不守恒`);
    } else if (
      [item.unitCost, item.differenceAmount, item.appliedBeforeQty, item.appliedAfterQty].some(
        (value) => value != null,
      )
    ) {
      return fail(`明细 ${item.id} 未入账却携带入账结果`);
    }
    groups.get(item.stocktakeId)!.push(item);
  }
  for (const [id, head] of heads) {
    const items = groups.get(id)!;
    if (items.length === 0 || items.length > MAX_STOCKTAKE_ITEMS)
      return fail(`单据 ${id} 的明细数量不正确`);
    if (head.status === 'confirmed') {
      const qty = items.reduce(
        (total, item) => total + Number(item.countedQty) - Number(item.bookQty),
        0,
      );
      const amount = items.reduce(
        (total, item) => total.plus(item.differenceAmount as Decimal.Value),
        new Decimal(0),
      );
      if (
        qty !== head.totalDifferenceQty ||
        !amount.eq(head.totalDifferenceAmount as Decimal.Value)
      )
        return fail(`单据 ${id} 的入账合计不守恒`);
    }
  }
  return { ok: true };
}

const canonical = (record: RecordData): RecordData =>
  Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => key !== 'createdAt' && key !== 'updatedAt')
      .map(([key, value]) => {
        if (value == null) return [key, null];
        if (['unitCost', 'differenceAmount', 'totalDifferenceAmount'].includes(key))
          return [key, new Decimal(value as Decimal.Value).toString()];
        if (key.endsWith('At')) return [key, new Date(value as string).toISOString()];
        return [key, value];
      }),
  );

export function validateStocktakeMergeRecords(
  incoming: RecordData[],
  incomingItems: RecordData[],
  existing: RecordData[],
  existingItems: RecordData[],
): Validation {
  const existingIds = new Map(existing.map((row) => [row.id, row]));
  const existingNos = new Map(existing.map((row) => [row.orderNo, row]));
  const existingItemIds = new Map(existingItems.map((row) => [row.id, row]));
  const normalizedItems = (items: RecordData[], id: unknown) =>
    items
      .filter((item) => item.stocktakeId === id)
      .map(canonical)
      .sort((a, b) => Number(a.id) - Number(b.id));
  for (const row of incoming) {
    const current = existingIds.get(row.id);
    const sameNo = existingNos.get(row.orderNo);
    if (
      (sameNo && sameNo.id !== row.id) ||
      (current &&
        (!isDeepStrictEqual(canonical(current), canonical(row)) ||
          !isDeepStrictEqual(
            normalizedItems(incomingItems, row.id),
            normalizedItems(existingItems, row.id),
          )))
    )
      return fail(`单据 ${row.id} 与现有记录冲突，不能合并恢复`);
  }
  for (const item of incomingItems) {
    const current = existingItemIds.get(item.id);
    if (current && !isDeepStrictEqual(canonical(current), canonical(item)))
      return fail(`明细 ${item.id} 与现有记录冲突，不能合并恢复`);
  }
  return { ok: true };
}
