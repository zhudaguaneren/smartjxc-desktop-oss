interface SelectableSupplierProduct {
  id: number;
  name: string;
  code: string;
}

export const updateSupplierProductSelection = (
  previous: number[],
  productId: number,
  bound: boolean,
): number[] => bound
  ? previous.includes(productId) ? previous : [...previous, productId]
  : previous.filter((id) => id !== productId);

export const updateSupplierBulkSelection = (
  previous: number[],
  productIds: number[],
  bound: boolean,
): number[] => bound
  ? Array.from(new Set([...previous, ...productIds]))
  : previous.filter((id) => !productIds.includes(id));

export const filterSupplierProducts = <T extends SelectableSupplierProduct>(
  categoryProducts: T[],
  boundProductIdSet: Set<number>,
  productSearchKeyword: string,
): T[] => {
  const normalizedKeyword = productSearchKeyword.trim().toLowerCase();
  const matchedProducts = categoryProducts.filter((product) => {
    if (!normalizedKeyword) {
      return true;
    }
    return (
      product.name.toLowerCase().includes(normalizedKeyword) ||
      product.code.toLowerCase().includes(normalizedKeyword)
    );
  });

  const boundProducts: T[] = [];
  const unboundProducts: T[] = [];

  matchedProducts.forEach((product) => {
    if (boundProductIdSet.has(product.id)) {
      boundProducts.push(product);
    } else {
      unboundProducts.push(product);
    }
  });

  return [...boundProducts, ...unboundProducts];
};
