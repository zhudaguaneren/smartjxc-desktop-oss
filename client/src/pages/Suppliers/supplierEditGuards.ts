type SupplierCategoryCacheOptions = {
  selectedSupplierId?: number | null;
  editingSupplierId?: number | null;
  supplierBindingLoading: boolean;
};

type SupplierSavePayloadOptions<TValues extends Record<string, unknown>> = {
  values: TValues;
  editingSupplierId?: number | null;
  categoryIds: number[];
  categoryIdsHydrated: boolean;
};

export const canReuseSupplierCategoryCache = ({
  selectedSupplierId,
  editingSupplierId,
  supplierBindingLoading,
}: SupplierCategoryCacheOptions): boolean => {
  return Boolean(
    selectedSupplierId &&
      editingSupplierId &&
      selectedSupplierId === editingSupplierId &&
      !supplierBindingLoading,
  );
};

export const buildSupplierSavePayload = <TValues extends Record<string, unknown>>({
  values,
  editingSupplierId,
  categoryIds,
  categoryIdsHydrated,
}: SupplierSavePayloadOptions<TValues>): TValues & { categoryIds?: number[] } => {
  if (editingSupplierId && !categoryIdsHydrated) {
    return { ...values };
  }

  return {
    ...values,
    categoryIds,
  };
};
