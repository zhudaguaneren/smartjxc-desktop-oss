export const MAX_STOCKTAKE_ITEMS = 2000;

export const STOCKTAKE_STATUSES = [
  "draft",
  "pending",
  "confirmed",
  "cancelled",
] as const;

export type StocktakeStatus = (typeof STOCKTAKE_STATUSES)[number];

export const STOCKTAKE_STATUS_LABELS: Record<StocktakeStatus, string> = {
  draft: "盘点中",
  pending: "待复核",
  confirmed: "已入账",
  cancelled: "已取消",
};

export interface StocktakeItemDto {
  id: number;
  stocktakeId: number;
  productId: number;
  productCode: string;
  productName: string;
  unit: string | null;
  bookQty: number;
  snapshotLogId: number;
  countedQty: number | null;
  reason: string | null;
  countedAt: string | null;
  countedBy: number | null;
  unitCost: string | null;
  differenceAmount: string | null;
  appliedBeforeQty: number | null;
  appliedAfterQty: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface StocktakeDto {
  id: number;
  orderNo: string;
  title: string;
  status: StocktakeStatus;
  version: number;
  remark: string | null;
  createdBy: number;
  submittedBy: number | null;
  approvedBy: number | null;
  submittedAt: string | null;
  approvedAt: string | null;
  reviewRemark: string | null;
  totalDifferenceQty: number;
  totalDifferenceAmount: string;
  createdAt: string;
  updatedAt: string;
  items?: StocktakeItemDto[];
}

export interface StocktakeListResult {
  items: StocktakeDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateStocktakeInput {
  title: string;
  productIds: number[];
  remark?: string;
}

export interface SaveStocktakeInput {
  version: number;
  remark?: string;
  items: Array<{
    productId: number;
    countedQty: number | null;
    reason?: string;
  }>;
}
