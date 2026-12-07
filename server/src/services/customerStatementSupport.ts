import Decimal from 'decimal.js';
import type { CustomerStatementType } from '@shared/types/customer-statement';

export const statementMoney = (value: Decimal.Value | null | undefined): number =>
  new Decimal(value ?? 0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
export const statementDay = (date: Date): string =>
  new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
export const statementDate = (day: string): Date => new Date(`${day}T00:00:00+08:00`);
export const shiftStatementDay = (day: string, count: number): string =>
  statementDay(new Date(statementDate(day).getTime() + count * 86400000));
export const statementLedgerEntry = (log: {
  type: string;
  refType?: string | null;
  amount: Decimal.Value;
}): { type: CustomerStatementType; amount: number; balanceChange: number } => {
  const value = new Decimal(log.amount);
  if (log.type === 'receive')
    return {
      type: 'receipt',
      amount: statementMoney(value),
      balanceChange: statementMoney(value.negated()),
    };
  if (log.type === 'pay')
    return { type: 'refund', amount: statementMoney(value), balanceChange: statementMoney(value) };
  if (log.refType === 'sales_return' && value.isNegative())
    return {
      type: 'return',
      amount: statementMoney(value.negated()),
      balanceChange: statementMoney(value),
    };
  if (log.refType === 'sales_order' && !value.isNegative())
    return {
      type: 'purchase',
      amount: statementMoney(value),
      balanceChange: statementMoney(value),
    };
  return {
    type: 'adjustment',
    amount: statementMoney(value),
    balanceChange: statementMoney(value),
  };
};
