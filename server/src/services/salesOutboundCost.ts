import Decimal from 'decimal.js';

const CostDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
type NumericLike = string | number | null | undefined;

type RecordedOutboundCost = {
  outboundCostAmount?: NumericLike;
  outboundCostQuantity?: NumericLike;
};

export type SalesOutboundCostUpdate = {
  outboundCostAmount: string;
  outboundCostQuantity: number;
  snapshot_cost_price: number | null;
};

// 先计算、校验整笔出库成本，再由调用方在库存事务中保存；不使用草稿估价反推历史金额。
export const buildSalesItemOutboundCostUpdate = (
  item: RecordedOutboundCost,
  batchQuantity: number,
  unitCostPrice: NumericLike,
  previousOutboundQuantity: number,
): SalesOutboundCostUpdate => {
  const recordedQuantity =
    item.outboundCostQuantity === null || item.outboundCostQuantity === undefined
      ? 0
      : Number(item.outboundCostQuantity);
  const missingAmount = item.outboundCostAmount === null || item.outboundCostAmount === undefined;
  if (
    !Number.isSafeInteger(batchQuantity) ||
    batchQuantity <= 0 ||
    !Number.isSafeInteger(previousOutboundQuantity) ||
    previousOutboundQuantity < 0 ||
    !Number.isSafeInteger(recordedQuantity) ||
    recordedQuantity < 0 ||
    recordedQuantity > previousOutboundQuantity ||
    (recordedQuantity > 0 && missingAmount) ||
    unitCostPrice === null ||
    unitCostPrice === undefined ||
    String(unitCostPrice).trim() === ''
  ) {
    throw new Error('出库数量或成本记录无效');
  }
  const previousAmount = new CostDecimal(missingAmount ? 0 : item.outboundCostAmount!);
  const unitCost = new CostDecimal(unitCostPrice);
  if (
    !previousAmount.isFinite() ||
    previousAmount.lt(0) ||
    (recordedQuantity === 0 && !previousAmount.isZero()) ||
    !unitCost.isFinite() ||
    unitCost.lt(0)
  ) {
    throw new Error('出库成本无效');
  }
  const amount = previousAmount.plus(unitCost.mul(batchQuantity));
  const quantity = recordedQuantity + batchQuantity;
  return {
    outboundCostAmount: amount.toFixed(2),
    outboundCostQuantity: quantity,
    // 历史出库数量没有实记成本时保留缺口，只有完整覆盖才能展示已送均价。
    snapshot_cost_price:
      quantity === previousOutboundQuantity + batchQuantity
        ? amount.div(quantity).toDecimalPlaces(2).toNumber()
        : null,
  };
};
