import Decimal from 'decimal.js';

export type NumericLike = number | string | null | undefined;
export type DateLike = string | Date | null | undefined;

export type DashboardTrendRow = {
  date?: DateLike;
  amount?: NumericLike;
  customerName?: string | null;
  supplierName?: string | null;
};

export type DashboardTopProductRow = {
  product_id?: NumericLike;
  name?: string | null;
  total_qty?: NumericLike;
  total_amount?: NumericLike;
};

export type DateRangeReplacements = {
  start: Date;
  end: Date;
};

export const toNumber = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  return 0;
};

export const toIsoDate = (value: unknown): string => {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === 'string' && value) {
    return value;
  }

  return '';
};

export const toMoneyDecimal = (value: unknown): Decimal => new Decimal(Number(value) || 0);
