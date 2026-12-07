export const PURCHASE_REPORT_INCLUDED_STATUSES = [
  'completed',
  'partially_returned',
  'fully_returned',
] as const;

export interface SupplierBreakdownQueryRow {
  supplierName: string;
  total_qty: number | string;
  weighted_avg_price: number | string;
  min_price: number | string;
  max_price: number | string;
  purchase_times: number | string;
}

export interface SupplierBreakdownItem {
  supplierName: string;
  totalQty: number;
  ratioPct: number;
  weightedAvgPrice: number;
  minPrice: number;
  maxPrice: number;
  purchaseTimes: number;
}

export interface SupplierBreakdownResult {
  totalQuantity: number;
  supplierBreakdown: SupplierBreakdownItem[];
}

export interface PriceComparisonResult {
  minPrice: number;
  maxPrice: number;
  spread: number;
  isDifferent: boolean;
}

const toNumber = (value: number | string | null | undefined): number => Number(value || 0);

const round2 = (value: number): number => Number(value.toFixed(2));

export const buildSupplierBreakdown = (
  rows: SupplierBreakdownQueryRow[],
): SupplierBreakdownResult => {
  const totalQuantity = rows.reduce((sum, row) => sum + toNumber(row.total_qty), 0);

  const supplierBreakdown = rows.map((row) => {
    const totalQty = toNumber(row.total_qty);
    const ratioPct = totalQuantity > 0 ? round2((totalQty / totalQuantity) * 100) : 0;

    return {
      supplierName: row.supplierName,
      totalQty,
      ratioPct,
      weightedAvgPrice: round2(toNumber(row.weighted_avg_price)),
      minPrice: round2(toNumber(row.min_price)),
      maxPrice: round2(toNumber(row.max_price)),
      purchaseTimes: toNumber(row.purchase_times),
    };
  });

  return { totalQuantity, supplierBreakdown };
};

export const buildPriceComparison = (prices: Array<number | string>): PriceComparisonResult => {
  const normalized = prices.map((item) => toNumber(item)).filter((item) => item > 0);

  if (normalized.length === 0) {
    return { minPrice: 0, maxPrice: 0, spread: 0, isDifferent: false };
  }

  const minPrice = Math.min(...normalized);
  const maxPrice = Math.max(...normalized);
  const spread = round2(maxPrice - minPrice);

  return {
    minPrice: round2(minPrice),
    maxPrice: round2(maxPrice),
    spread,
    isDifferent: spread > 0,
  };
};
