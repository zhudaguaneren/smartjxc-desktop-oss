/** 机动费金融子单只承载应收；实际履约由机动费流水记录。 */
export declare const isCustomerFundSalesOrder: (orderType: string | null | undefined) => boolean;
export declare const isNonStockSalesOrder: (orderType: string | null | undefined) => boolean;
export type SalesOrderType = "standard" | "advance_settlement" | "customer_fund" | "customer_fund_overage";
