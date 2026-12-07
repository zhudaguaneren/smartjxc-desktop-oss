export type StockChangeInput = {
  stockQty: number;
  quantity: number;
};

export type StockChangeResult = {
  beforeQty: number;
  afterQty: number;
  logQuantity: number;
};

const assertPositiveQuantity = (quantity: number): void => {
  if (!Number.isFinite(Number(quantity)) || Number(quantity) <= 0) {
    throw new Error('数量必须大于0');
  }
};

export const assertSufficientStock = (input: {
  productName: string;
  stockQty: number;
  quantity: number;
}): void => {
  assertPositiveQuantity(input.quantity);
  if (input.stockQty < input.quantity) {
    throw new Error(
      `Insufficient stock for "${input.productName}". Current: ${input.stockQty}, Required: ${input.quantity}`,
    );
  }
};

export const buildStockDeduction = (input: StockChangeInput): StockChangeResult => {
  assertPositiveQuantity(input.quantity);
  return {
    beforeQty: input.stockQty,
    afterQty: input.stockQty - input.quantity,
    logQuantity: -input.quantity,
  };
};

export const buildStockIncrease = (input: StockChangeInput): StockChangeResult => {
  assertPositiveQuantity(input.quantity);
  return {
    beforeQty: input.stockQty,
    afterQty: input.stockQty + input.quantity,
    logQuantity: input.quantity,
  };
};
