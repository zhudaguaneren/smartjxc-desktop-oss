import Decimal from 'decimal.js';
// FinanceLog.amount 与主体余额采用 DECIMAL(12, 2)。
export const MAX_PAYMENT_AMOUNT = 9999999999.99;

const invalidAmount = (message: string): Error & { status: number } =>
  Object.assign(new Error(message), { status: 400 });

/** 在任何查询和写入之前验证原始金额，禁止静默四舍五入真实现金流。 */
export const normalizePaymentAmount = (value: unknown): number => {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(value.trim()))
  ) {
    throw invalidAmount('金额必须是最多两位小数的正数');
  }
  const amount = new Decimal(typeof value === 'string' ? value.trim() : value);
  if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) {
    throw invalidAmount('金额必须是最多两位小数的有限正数');
  }
  if (amount.gt(MAX_PAYMENT_AMOUNT)) {
    throw invalidAmount(`金额不能超过 ${MAX_PAYMENT_AMOUNT.toFixed(2)}`);
  }
  return amount.toNumber();
};

/** 单笔金额合法时，累计余额仍可能超出数据库可保存范围。 */
export const assertPaymentBalanceRange = (value: number): number => {
  if (!Number.isFinite(value) || new Decimal(value).abs().gt(MAX_PAYMENT_AMOUNT)) {
    throw invalidAmount('收付款后的余额超出数据库金额范围');
  }
  return value;
};
