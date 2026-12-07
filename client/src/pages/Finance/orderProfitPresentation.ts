export type OrderCostStatus = "pending" | "partial" | "complete";

export interface OrderProfitPresentationItem {
  salesAmount?: string | number | null;
  costAmount?: string | number | null;
  businessFee?: string | number | null;
  taxCost?: string | number | null;
  transportationCost?: string | number | null;
  grossProfit?: string | number | null;
  costMissing?: boolean;
  costStatus?: OrderCostStatus;
}

const toNumber = (value: string | number | null | undefined): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

export const isOrderProfitFinal = (item: OrderProfitPresentationItem) =>
  item.costMissing !== true &&
  (item.costStatus === undefined || item.costStatus === "complete");

export const getFinalGrossProfitValue = (
  item: OrderProfitPresentationItem,
): number | null =>
  isOrderProfitFinal(item) ? toNumber(item.grossProfit) : null;

export const buildOrderProfitSummary = (
  items: OrderProfitPresentationItem[],
) => {
  let totalSales = 0;
  let finalizedSales = 0;
  let totalCost = 0;
  let totalProfit = 0;
  let pendingCostCount = 0;

  for (const item of items) {
    const salesAmount = toNumber(item.salesAmount);
    totalSales += salesAmount;

    if (!isOrderProfitFinal(item)) {
      pendingCostCount += 1;
      continue;
    }

    finalizedSales += salesAmount;
    totalCost +=
      toNumber(item.costAmount) +
      toNumber(item.businessFee) +
      toNumber(item.taxCost) +
      toNumber(item.transportationCost);
    totalProfit += toNumber(item.grossProfit);
  }

  return {
    totalSales,
    finalizedSales,
    totalCost,
    totalProfit,
    profitRate: finalizedSales > 0 ? (totalProfit / finalizedSales) * 100 : 0,
    pendingCostCount,
  };
};
