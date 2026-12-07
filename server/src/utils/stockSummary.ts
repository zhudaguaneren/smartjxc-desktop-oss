import Decimal from 'decimal.js';

export interface StockSummaryInput {
  stockQty: number;
  costPrice: number | string | null | undefined;
  minStock: number;
}

export interface StockSummaryResult {
  totalProducts: number;
  totalStock: number;
  totalValue: number;
  warningCount: number;
  zeroStockCount: number;
}

export function calculateStockSummary(products: StockSummaryInput[]): StockSummaryResult {
  let totalStock = 0;
  let totalValue = new Decimal(0);
  let warningCount = 0;
  let zeroStockCount = 0;

  for (const product of products) {
    const stockQty = Number(product.stockQty) || 0;
    const minStock = Number(product.minStock) || 0;
    const costPrice = new Decimal(product.costPrice || 0);

    totalStock += stockQty;
    totalValue = totalValue.plus(costPrice.mul(stockQty));

    if (stockQty === 0) {
      zeroStockCount += 1;
    } else if (stockQty <= minStock) {
      warningCount += 1;
    }
  }

  return {
    totalProducts: products.length,
    totalStock,
    totalValue: totalValue.toDecimalPlaces(2).toNumber(),
    warningCount,
    zeroStockCount,
  };
}
