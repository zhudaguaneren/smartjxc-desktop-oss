import { Op, type Transaction } from 'sequelize';
import { PurchaseItem, PurchaseOrder } from '../models';
import { readRetiredSalesPurchaseLinks } from './purchase/retiredPurchaseReferenceProbe';
import { FINANCIAL_PURCHASE_ORDER_STATUSES } from '../utils/financeRecognition';
import {
  buildSalesItemCostKey,
  confirmedOutboundAmount,
  CostDecimal,
  isPositiveId,
  prepareLinkedSalesFallbackCostLookup,
  SalesFallbackCostMap,
  toPositiveNumber,
  type SalesCostLookupItem,
  type SalesCostLookupOrder,
} from '../../../shared/contracts/linked-sales-cost.runtime.js';

export { buildSalesItemCostKey, prepareLinkedSalesFallbackCostLookup, SalesFallbackCostMap };
export type { SalesCostLookupOrder };

export const resolveSalesItemConfirmedCost = (
  salesOrderId: number,
  item: SalesCostLookupItem,
  fallbackCosts: Map<string, number>,
  needSplitDelivery = false,
): {
  unitCostPrice: number | null;
  originalCostAmount: string | null;
  costSource: 'snapshot' | 'linked_purchase' | 'missing';
} => {
  const quantity = toPositiveNumber(item.quantity);
  const outboundAmount = confirmedOutboundAmount(item);
  if (outboundAmount !== null)
    return {
      unitCostPrice: new CostDecimal(outboundAmount).div(quantity!).toNumber(),
      originalCostAmount: outboundAmount,
      costSource: 'snapshot',
    };
  // 旧分批单的 snapshot 可能仍是草稿估价，只有完整实记金额才可确认。
  const snapshot = needSplitDelivery ? null : toPositiveNumber(item.snapshot_cost_price);
  if (snapshot !== null)
    return {
      unitCostPrice: snapshot,
      originalCostAmount:
        quantity !== null ? new CostDecimal(snapshot).mul(quantity).toFixed(2) : null,
      costSource: 'snapshot',
    };
  const storedLinkedAmount = item.historicalLinkedCostAmount;
  const coveredQuantity = item.historicalLinkedCostQuantity;
  if (
    typeof storedLinkedAmount === 'string' &&
    /^(?:0|[1-9]\d{0,17})\.\d{2}$/.test(storedLinkedAmount) &&
    storedLinkedAmount !== '0.00' &&
    typeof coveredQuantity === 'number' &&
    Number.isInteger(coveredQuantity) &&
    coveredQuantity > 0 &&
    coveredQuantity <= 2147483647 &&
    coveredQuantity === item.quantity
  ) {
    return {
      unitCostPrice: new CostDecimal(storedLinkedAmount).div(coveredQuantity).toNumber(),
      originalCostAmount: storedLinkedAmount,
      costSource: 'linked_purchase',
    };
  }
  const key = buildSalesItemCostKey(salesOrderId, item);
  const linkedCost = toPositiveNumber(fallbackCosts.get(key));
  if (linkedCost !== null)
    return {
      unitCostPrice: linkedCost,
      originalCostAmount:
        fallbackCosts instanceof SalesFallbackCostMap
          ? fallbackCosts.originalCostAmounts.get(key) || null
          : quantity !== null
            ? new CostDecimal(linkedCost).mul(quantity).toFixed(2)
            : null,
      costSource: 'linked_purchase',
    };
  // 商品当前成本和无关采购只能用于估算，不能作为历史销售已确认成本。
  return { unitCostPrice: null, originalCostAmount: null, costSource: 'missing' };
};

// 分次退货按累计份额的差額冲回，最后一次退完时必然冲回原始总成本。
export const resolveSalesItemReturnCostAmount = (
  salesOrderId: number,
  item: SalesCostLookupItem,
  fallbackCosts: Map<string, number>,
  returnQuantity: number,
  needSplitDelivery = false,
): string | null => {
  const { originalCostAmount } = resolveSalesItemConfirmedCost(
    salesOrderId,
    item,
    fallbackCosts,
    needSplitDelivery,
  );
  if (originalCostAmount === null) return null;
  const quantity = Number(item.quantity);
  const returned = Number(item.returnedQty || 0);
  if (
    !Number.isSafeInteger(returnQuantity) ||
    returnQuantity <= 0 ||
    returned < 0 ||
    !Number.isSafeInteger(returned) ||
    returned + returnQuantity > quantity
  ) {
    throw new Error('退货数量超出原销售成本可分配范围');
  }
  const amount = new CostDecimal(originalCostAmount);
  const before = amount.mul(returned).div(quantity).toDecimalPlaces(2);
  const after = amount
    .mul(returned + returnQuantity)
    .div(quantity)
    .toDecimalPlaces(2);
  return after.minus(before).toFixed(2);
};

export const resolveSalesItemRemainingCostAmount = (
  salesOrderId: number,
  item: SalesCostLookupItem,
  fallbackCosts: Map<string, number>,
  needSplitDelivery = false,
): string | null => {
  const { originalCostAmount } = resolveSalesItemConfirmedCost(
    salesOrderId,
    item,
    fallbackCosts,
    needSplitDelivery,
  );
  if (originalCostAmount === null) return null;
  const quantity = Number(item.quantity);
  const returned = Math.min(quantity, Math.max(0, Number(item.returnedQty || 0)));
  const amount = new CostDecimal(originalCostAmount);
  return amount.minus(amount.mul(returned).div(quantity).toDecimalPlaces(2)).toFixed(2);
};

// 所有查询沿用调用方事务，保证财务报表读取同一快照。
export const loadLinkedSalesFallbackCostMap = async (
  orders: SalesCostLookupOrder[],
  transaction?: Transaction,
): Promise<SalesFallbackCostMap> => {
  const lookup = prepareLinkedSalesFallbackCostLookup(orders);
  if (lookup.salesOrderIds.length === 0) return new SalesFallbackCostMap();

  const links = await readRetiredSalesPurchaseLinks(
    {
      kind: 'cost',
      salesOrderIds: lookup.salesOrderIds,
      productIds: lookup.productIds,
    },
    transaction,
  );
  const purchaseOrderIds = [
    ...new Set(links.map((link) => Number(link.purchaseOrderId)).filter(isPositiveId)),
  ];
  if (purchaseOrderIds.length === 0) return new SalesFallbackCostMap();
  const purchaseItems = await PurchaseItem.findAll({
    where: {
      orderId: { [Op.in]: purchaseOrderIds },
      productId: { [Op.in]: lookup.productIds },
    },
    include: [
      {
        model: PurchaseOrder,
        as: 'order',
        where: { status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] } },
        required: true,
        attributes: ['id', 'createdAt', 'status'],
      },
    ],
    attributes: ['id', 'orderId', 'productId', 'price', 'quantity'],
    transaction,
  });
  return lookup.resolve(links, purchaseItems);
};
