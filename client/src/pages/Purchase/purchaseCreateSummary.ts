import type { ProductItem } from './purchaseCreateTypes';

export const buildPurchaseCreateSummary = ({
  items,
  selectedSupplierId,
}: {
  items: ProductItem[];
  selectedSupplierId?: number;
}) => {
  const totalAmount = items.reduce((sum, item) => sum + (item.price ?? 0) * item.quantity, 0);
  const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalItems = items.length;
  const supplierCount = selectedSupplierId && items.length > 0 ? 1 : 0;

  return { totalAmount, totalQty, totalItems, supplierCount };
};
