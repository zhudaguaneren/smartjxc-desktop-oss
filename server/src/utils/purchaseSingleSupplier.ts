export interface BoundSupplierOption {
  id: number | string;
  name: string;
}

type SingleSupplierPurchaseItem = {
  productId: number;
  supplierId?: number | null;
};

type MultiSupplierPurchaseGroup = {
  supplierId: number;
  items: Array<{ productId: number }>;
};

type SupplierBindableItem = {
  pendingPurchaseQty?: number | null;
  quantity?: number | null;
  product?: {
    suppliers?: BoundSupplierOption[] | null;
  } | null;
};

const toPositiveInteger = (value: unknown): number | null => {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    return null;
  }
  return numeric;
};

const pushUnique = <T>(target: T[], value: T) => {
  if (!target.includes(value)) {
    target.push(value);
  }
};

export const findSingleSupplierPurchaseViolations = ({
  orderSupplierId,
  items,
  boundProductIds,
}: {
  orderSupplierId: number;
  items: SingleSupplierPurchaseItem[];
  boundProductIds: number[];
}) => {
  const mismatchedItemSupplierIds: number[] = [];
  const unboundProductIds: number[] = [];
  const boundProductIdSet = new Set(boundProductIds.map(Number));

  items.forEach((item) => {
    const itemSupplierId = toPositiveInteger(item.supplierId);
    if (itemSupplierId && itemSupplierId !== orderSupplierId) {
      pushUnique(mismatchedItemSupplierIds, itemSupplierId);
    }

    const productId = toPositiveInteger(item.productId);
    if (productId && !boundProductIdSet.has(productId)) {
      pushUnique(unboundProductIds, productId);
    }
  });

  return {
    mismatchedItemSupplierIds,
    unboundProductIds,
  };
};

export const findMultiSupplierPurchaseViolations = ({
  supplierGroups,
  boundSupplierIdsByProductId,
}: {
  supplierGroups: MultiSupplierPurchaseGroup[];
  boundSupplierIdsByProductId: Map<number, number[]>;
}) => {
  const duplicateProductIds: number[] = [];
  const invalidBindingSelections: Array<{ productId: number; supplierId: number }> = [];
  const seenProductIds = new Set<number>();

  supplierGroups.forEach((group) => {
    const supplierId = toPositiveInteger(group.supplierId);
    if (!supplierId) {
      return;
    }

    group.items.forEach((item) => {
      const productId = toPositiveInteger(item.productId);
      if (!productId) {
        return;
      }

      if (seenProductIds.has(productId)) {
        pushUnique(duplicateProductIds, productId);
      } else {
        seenProductIds.add(productId);
      }

      const boundSupplierIds = boundSupplierIdsByProductId.get(productId) || [];
      if (!boundSupplierIds.includes(supplierId)) {
        invalidBindingSelections.push({ productId, supplierId });
      }
    });
  });

  return {
    duplicateProductIds,
    invalidBindingSelections,
  };
};

export const groupLinkedSalesItemsBySupplier = <T extends SupplierBindableItem>(items: T[]) => {
  const supplierGroups: Array<{
    supplierId: number;
    supplierName: string;
    itemCount: number;
    totalQty: number;
    items: T[];
  }> = [];
  const groupIndexBySupplierId = new Map<number, number>();
  const unboundItems: T[] = [];

  items.forEach((item) => {
    const bindings = Array.isArray(item.product?.suppliers) ? item.product?.suppliers || [] : [];
    const normalizedBindings = bindings
      .map((supplier) => ({
        id: toPositiveInteger(supplier.id),
        name: (supplier.name || '').trim(),
      }))
      .filter((supplier): supplier is { id: number; name: string } => Boolean(supplier.id));

    if (!normalizedBindings.length) {
      unboundItems.push(item);
      return;
    }

    const qty = Number(item.pendingPurchaseQty ?? item.quantity ?? 0) || 0;

    normalizedBindings.forEach((supplier) => {
      const existingIndex = groupIndexBySupplierId.get(supplier.id);
      if (existingIndex === undefined) {
        supplierGroups.push({
          supplierId: supplier.id,
          supplierName: supplier.name || `供应商#${supplier.id}`,
          itemCount: 1,
          totalQty: qty,
          items: [item],
        });
        groupIndexBySupplierId.set(supplier.id, supplierGroups.length - 1);
        return;
      }

      const group = supplierGroups[existingIndex];
      group.itemCount += 1;
      group.totalQty += qty;
      group.items.push(item);
    });
  });

  return {
    supplierGroups,
    unboundItems,
  };
};
