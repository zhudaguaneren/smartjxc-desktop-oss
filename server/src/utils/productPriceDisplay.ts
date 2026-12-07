import type Product from '../models/Product';
import type CustomerProductPrice from '../models/CustomerProductPrice';

type ProductWithComputedPricing = ReturnType<Product['toJSON']> & {
  customerPrice?: number;
  effectivePrice?: number;
};

export const buildCustomerPriceMap = (
  customerPrices: Pick<CustomerProductPrice, 'productId' | 'price'>[],
): Record<number, number> =>
  customerPrices.reduce(
    (acc, cp) => {
      acc[cp.productId] = Number(cp.price);
      return acc;
    },
    {} as Record<number, number>,
  );

export const mapProductsWithCustomerPrices = (
  products: Pick<Product, 'id' | 'salePrice' | 'toJSON'>[],
  customerId: unknown,
  customerPriceMap: Record<number, number>,
): ProductWithComputedPricing[] =>
  products.map((p) => {
    const plain = p.toJSON() as ProductWithComputedPricing;
    if (customerId && customerPriceMap[p.id] !== undefined) {
      plain.customerPrice = customerPriceMap[p.id];
      plain.effectivePrice = customerPriceMap[p.id];
    } else {
      plain.effectivePrice = Number(p.salePrice);
    }
    return plain;
  });
