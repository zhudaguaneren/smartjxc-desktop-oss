import type Decimal from "decimal.js";

type NumericLike = number | string | null | undefined;

export type SalesCostLookupItem = {
  id?: NumericLike;
  productId?: NumericLike;
  quantity?: NumericLike;
  returnedQty?: NumericLike;
  snapshot_cost_price?: NumericLike;
  outboundCostAmount?: NumericLike;
  outboundCostQuantity?: NumericLike;
  historicalLinkedCostAmount?: NumericLike;
  historicalLinkedCostQuantity?: NumericLike;
  product?: { costPrice?: NumericLike } | null;
};

export type SalesCostLookupOrder = {
  id: NumericLike;
  orderType?: string;
  needSplitDelivery?: boolean;
  items?: SalesCostLookupItem[];
};

type LinkedSalesCostRow = {
  salesOrderId: NumericLike;
  salesItemId?: NumericLike;
  purchaseOrderId: NumericLike;
  purchaseItemId?: NumericLike;
  productId: NumericLike;
  quantity?: NumericLike;
};

type ConfirmedPurchaseCostRow = {
  id: NumericLike;
  orderId: NumericLike;
  productId: NumericLike;
  price: NumericLike;
  quantity?: NumericLike;
};

export declare const CostDecimal: typeof Decimal;
export declare const toPositiveNumber: (value: unknown) => number | null;
export declare const isPositiveId: (value: unknown) => boolean;
export declare const buildSalesItemCostKey: (
  salesOrderId: number,
  item: SalesCostLookupItem,
) => string;
export declare class SalesFallbackCostMap extends Map<string, number> {
  readonly originalCostAmounts: Map<string, string>;
}
export declare const confirmedOutboundAmount: (
  item: SalesCostLookupItem,
) => string | null;
export declare const prepareLinkedSalesFallbackCostLookup: (
  orders: readonly SalesCostLookupOrder[],
) => {
  salesOrderIds: number[];
  productIds: number[];
  resolve: (
    links: readonly LinkedSalesCostRow[],
    confirmedPurchaseItems: readonly ConfirmedPurchaseCostRow[],
  ) => SalesFallbackCostMap;
};

/** 仅供持久化资格判断。调用方须提供所涉采购组的完整关系。 */
export declare const resolveHistoricalCostPurchaseSources: <
  Source extends Pick<
    ConfirmedPurchaseCostRow,
    "id" | "orderId" | "productId" | "quantity"
  >,
>(
  links: readonly (LinkedSalesCostRow & { id: NumericLike })[],
  purchaseItems: readonly Source[],
) => {
  sourceByLinkId: Map<number, Source>;
  unsafeSalesGroups: Set<string>;
};
