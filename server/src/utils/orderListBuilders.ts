interface PurchaseOrderLite extends Record<string, unknown> {
  id?: number | string;
  orderNo?: string;
  purchaseSupplier?: {
    id?: number | string;
    name?: string;
  } | null;
}

const toInteger = (value: unknown): number | null => {
  const numeric = Number(value);
  if (!Number.isInteger(numeric)) return null;
  return numeric;
};

export const appendSupplierName = (
  map: Map<number, Set<string>>,
  purchaseOrderId: number | null,
  supplierName?: string | null,
) => {
  if (purchaseOrderId === null) return;
  const name = (supplierName || '').trim();
  if (!name) return;

  let set = map.get(purchaseOrderId);
  if (!set) {
    set = new Set<string>();
    map.set(purchaseOrderId, set);
  }
  set.add(name);
};

export const buildSupplierNameSetMapFromPurchaseOrders = <TOrder extends PurchaseOrderLite>(
  purchaseOrders: TOrder[],
): Map<number, Set<string>> => {
  const map = new Map<number, Set<string>>();
  for (const order of purchaseOrders) {
    const orderId = toInteger(order.id);
    if (orderId === null) continue;
    if (!map.has(orderId)) map.set(orderId, new Set<string>());
    appendSupplierName(map, orderId, order.purchaseSupplier?.name);
  }
  return map;
};
