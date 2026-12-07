export interface OrderReturnRow {
  itemId: number;
  productId: number;
  maxQuantity: number;
  returnQuantity: number;
}

export interface OrderReturnPayloadItem {
  itemId: number;
  productId: number;
  quantity: number;
}

const clampReturnQuantity = (
  quantity: number | null | undefined,
  maxQuantity: number,
): number => {
  const normalizedQuantity = Number.isFinite(quantity) ? Number(quantity) : 0;
  return Math.max(0, Math.min(normalizedQuantity, maxQuantity));
};

export const updateOrderReturnQuantity = <T extends OrderReturnRow>(
  rows: readonly T[],
  itemId: number,
  quantity: number | null | undefined,
): T[] =>
  rows.map((row) =>
    row.itemId === itemId
      ? ({
          ...row,
          returnQuantity: clampReturnQuantity(quantity, row.maxQuantity),
        } as T)
      : row,
  );

export const fillAllOrderReturnQuantities = <T extends OrderReturnRow>(
  rows: readonly T[],
): T[] =>
  rows.map(
    (row) =>
      ({
        ...row,
        returnQuantity: row.maxQuantity,
      }) as T,
  );

export const buildOrderReturnPayload = <T extends OrderReturnRow>(
  rows: readonly T[],
): OrderReturnPayloadItem[] =>
  rows
    .filter((row) => row.returnQuantity > 0)
    .map((row) => ({
      itemId: row.itemId,
      productId: row.productId,
      quantity: row.returnQuantity,
    }));
