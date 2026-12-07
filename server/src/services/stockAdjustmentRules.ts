import { createHash } from 'node:crypto';
import { badRequest } from '../utils/errors';

export type StockAdjustmentReceipt = {
  batchRefId: number;
  type: 'profit' | 'loss' | 'damage';
  totalQty: number;
  totalAmount: string;
  amountStatus: 'recorded';
};

export const normalizeStockAdjustmentKey = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,128}$/.test(value)) {
    throw badRequest('库存调整幂等键必须是 1-128 个非空可打印 ASCII 字符');
  }
  return value;
};

export const hashStockAdjustment = (payload: {
  type: string;
  remark?: string;
  items: { productId: number; adjustQty: number; reason?: string }[];
}): string =>
  createHash('sha256')
    .update(
      JSON.stringify({
        type: payload.type,
        remark: payload.remark ?? null,
        items: [...payload.items]
          .sort((left, right) => left.productId - right.productId)
          .map(({ productId, adjustQty, reason }) => ({
            productId,
            adjustQty,
            reason: reason ?? null,
          })),
      }),
    )
    .digest('hex');

export const isStockAdjustmentReceipt = (value: unknown): value is StockAdjustmentReceipt => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const receipt = value as Partial<StockAdjustmentReceipt>;
  return (
    Number.isSafeInteger(receipt.batchRefId) &&
    Number(receipt.batchRefId) > 0 &&
    Number(receipt.batchRefId) <= 2147483647 &&
    ['profit', 'loss', 'damage'].includes(String(receipt.type)) &&
    Number.isSafeInteger(receipt.totalQty) &&
    Number(receipt.totalQty) > 0 &&
    typeof receipt.totalAmount === 'string' &&
    /^(?:0|[1-9]\d{0,27})\.\d{2}$/.test(receipt.totalAmount) &&
    receipt.amountStatus === 'recorded'
  );
};
