/** 机动费金融子单只承载应收；实际履约由机动费流水记录。 */
export const isCustomerFundSalesOrder = (
  orderType: string | null | undefined,
): boolean =>
  orderType === "customer_fund" || orderType === "customer_fund_overage";

export const isNonStockSalesOrder = (
  orderType: string | null | undefined,
): boolean =>
  orderType === "advance_settlement" || isCustomerFundSalesOrder(orderType);

export type SalesOrderType =
  | "standard"
  | "advance_settlement"
  | "customer_fund"
  | "customer_fund_overage";
