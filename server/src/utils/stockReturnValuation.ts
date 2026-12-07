import Decimal from 'decimal.js';
import { badRequest } from './errors';

type StockReturnLine = { productId: number; quantity: number } & (
  | { unitCost: number | string }
  | { costAmount: string }
);

// 同商品的多个明细先合并金额，再计算一次回补均价，避免结果随明细拆分方式变化。
export const groupStockReturns = (
  lines: ReadonlyArray<StockReturnLine>,
): Array<{ productId: number; quantity: number; totalAmount: string }> => {
  const groups = new Map<number, { quantity: number; amount: Decimal }>();
  for (const line of lines) {
    let cost: Decimal;
    try {
      cost =
        'costAmount' in line
          ? new Decimal(line.costAmount)
          : new Decimal(line.unitCost).mul(line.quantity);
    } catch {
      throw badRequest('库存回补缺少有效的原出库成本', 'MISSING_RETURN_COST');
    }
    if (!cost.isFinite() || cost.isNegative()) {
      throw badRequest('库存回补缺少有效的原出库成本', 'MISSING_RETURN_COST');
    }
    const previous = groups.get(line.productId);
    groups.set(line.productId, {
      quantity: (previous?.quantity || 0) + line.quantity,
      amount: (previous?.amount || new Decimal(0)).plus(cost),
    });
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([productId, group]) => ({
      productId,
      quantity: group.quantity,
      totalAmount: group.amount.toString(),
    }));
};
