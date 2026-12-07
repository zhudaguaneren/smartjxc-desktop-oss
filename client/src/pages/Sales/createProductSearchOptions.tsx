import React from 'react';
import type { Product } from '../../services/products';
import type { SearchSelectOption } from '../../components/SearchSelect/index';

export type SelectableProduct = Product;
export type ProductSearchOption = SearchSelectOption<SelectableProduct>;

export const getProductDisplayPrice = (product: SelectableProduct) =>
  Number(product.effectivePrice ?? product.salePrice ?? product.price ?? 0);

export const buildSalesProductSearchOption = (
  product: SelectableProduct,
): ProductSearchOption => {
  const displayPrice = getProductDisplayPrice(product);

  return {
    label: <span>{product.name}</span>,
    value: product.id,
    data: {
      ...product,
      effectivePrice: displayPrice,
    },
  };
};
