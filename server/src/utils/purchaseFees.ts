import Decimal from 'decimal.js';
import { badRequest } from './errors';

export const normalizePurchaseFees = (value: unknown): number => {
  if (value === undefined || value === null) return 0;
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(value.trim()))
  ) {
    throw badRequest('附加费用必须是最多两位小数的非负金额');
  }
  const amount = new Decimal(typeof value === 'string' ? value.trim() : value);
  if (
    !amount.isFinite() ||
    amount.lt(0) ||
    amount.decimalPlaces() > 2 ||
    amount.gt('9999999999.99')
  ) {
    throw badRequest('附加费用必须是数据库范围内、最多两位小数的非负金额');
  }
  return amount.toNumber();
};
