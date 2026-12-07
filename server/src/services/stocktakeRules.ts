import Decimal from 'decimal.js';
import { badRequest, conflict } from '../utils/errors';

export const MAX_STOCKTAKE_QUANTITY = 2147483647;
export const { MAX_STOCKTAKE_ITEMS } =
  require('../../../shared/contracts/stocktake.runtime.js') as typeof import('../../../shared/contracts/stocktake.runtime');

export function validateCountedQty(value: unknown): number | null {
  if (value === null) return null;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_STOCKTAKE_QUANTITY
  ) {
    throw badRequest('实盘数量必须是允许范围内的非负整数', 'INVALID_STOCKTAKE_QUANTITY');
  }
  return value;
}

export function assertStocktakeSnapshot(
  bookQty: number,
  snapshotLogId: number,
  currentQty: number,
  latestLogId: number,
): void {
  if (bookQty !== currentQty || snapshotLogId !== latestLogId) {
    throw conflict('商品库存已变动，请重取账面快照并重新盘点后录入', 'STOCKTAKE_SNAPSHOT_CHANGED');
  }
}

export function buildStocktakeAdjustment(
  bookQty: number,
  countedQty: number,
  currentQty: number,
  cost: string | number,
) {
  validateCountedQty(countedQty);
  const differenceQty = countedQty - bookQty;
  const afterQty = currentQty + differenceQty;
  if (afterQty < 0)
    throw conflict('当前库存不足以应用盘亏，请核对库存后重新盘点', 'INSUFFICIENT_STOCK');
  if (
    !Number.isSafeInteger(afterQty) ||
    afterQty > MAX_STOCKTAKE_QUANTITY ||
    !Number.isSafeInteger(differenceQty) ||
    Math.abs(differenceQty) > MAX_STOCKTAKE_QUANTITY
  ) {
    throw badRequest('盘点调整数量超出允许范围', 'INVALID_STOCKTAKE_QUANTITY');
  }
  let unitCost: Decimal;
  try {
    unitCost = new Decimal(cost);
  } catch {
    throw badRequest('商品成本无效', 'INVALID_STOCKTAKE_COST');
  }
  if (!unitCost.isFinite() || unitCost.isNegative())
    throw badRequest('商品成本无效', 'INVALID_STOCKTAKE_COST');
  const amount = unitCost.mul(differenceQty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (amount.abs().gte('10000000000000000'))
    throw badRequest('盘点差异金额超出允许范围', 'INVALID_STOCKTAKE_AMOUNT');
  return {
    differenceQty,
    afterQty,
    unitCost: unitCost.toFixed(2),
    differenceAmount: amount.toFixed(2),
  };
}
