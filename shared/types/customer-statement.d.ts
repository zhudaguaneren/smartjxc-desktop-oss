/** 客户销售对账契约；声明文件兼容服务端独立 rootDir。 */
export interface CustomerStatementPeriodRange {
  startDate: string;
  endDate: string;
}
export type CustomerStatementType =
  | "purchase"
  | "return"
  | "receipt"
  | "refund"
  | "adjustment";
export interface CustomerStatementLine {
  id: number;
  date: string;
  type: CustomerStatementType;
  amount: number;
  balanceChange: number;
  balance: number;
  orderId: number | null;
  orderNo: string | null;
  remark: string;
}
export interface CustomerStatement {
  dateRange: CustomerStatementPeriodRange;
  summary: {
    openingBalance: number;
    purchaseAmount: number;
    returnAmount: number;
    receiptAmount: number;
    refundAmount: number;
    adjustmentAmount: number;
    closingBalance: number;
  };
  hasDiscrepancy: boolean;
  basis: "finance_logs";
  list: CustomerStatementLine[];
  total: number;
  page: number;
  pageSize: number;
}
