export type MasterDataPayload = Record<string, unknown>;

export type CustomerMasterDataPayload = {
  code?: string;
  name?: string;
  shortName?: string;
  contact?: string;
  phone?: string;
  address?: string;
  creditPeriod?: number;
  status?: number;
  paymentMethod?: string;
  remark?: string;
};

export type SupplierMasterDataPayload = {
  code?: string;
  name?: string;
  contact?: string;
  phone?: string;
  address?: string;
  paymentTerms?: number;
  paymentMethod?: string;
  status?: number;
  remark?: string;
};

export type ProductMasterDataPayload = {
  name?: string;
  categoryId?: number;
  unit?: string;
  spec?: string;
  costPrice?: number;
  salePrice?: number;
  minStock?: number;
  maxStock?: number;
  supplierId?: number;
  purchaseLeadDays?: number | null;
  minOrderQty?: number;
  packageMultiple?: number;
  status?: number;
  remark?: string;
};

export const PROTECTED_MASTER_DATA_FIELDS = ['balance', 'stockQty'] as const;

export const CUSTOMER_MASTER_DATA_FIELDS = [
  'code',
  'name',
  'shortName',
  'contact',
  'phone',
  'address',
  'creditPeriod',
  'status',
  'paymentMethod',
  'remark',
] as const;

export const SUPPLIER_MASTER_DATA_FIELDS = [
  'code',
  'name',
  'contact',
  'phone',
  'address',
  'paymentTerms',
  'paymentMethod',
  'status',
  'remark',
] as const;

export const PRODUCT_MASTER_DATA_FIELDS = [
  'name',
  'categoryId',
  'unit',
  'spec',
  'costPrice',
  'salePrice',
  'minStock',
  'maxStock',
  'supplierId',
  'purchaseLeadDays',
  'minOrderQty',
  'packageMultiple',
  'status',
  'remark',
] as const;

const toPayload = (input: unknown): MasterDataPayload =>
  input && typeof input === 'object' && !Array.isArray(input) ? (input as MasterDataPayload) : {};

export const findProtectedMasterDataField = (input: unknown): string | undefined => {
  const payload = toPayload(input);
  return PROTECTED_MASTER_DATA_FIELDS.find((field) =>
    Object.prototype.hasOwnProperty.call(payload, field),
  );
};

export const pickMasterDataPayload = <Payload extends object = MasterDataPayload>(
  input: unknown,
  allowedFields: readonly string[],
): Payload => {
  const payload = toPayload(input);
  const picked: MasterDataPayload = {};

  allowedFields.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(payload, field)) {
      picked[field] = payload[field];
    }
  });

  return picked as Payload;
};

export const getProtectedMasterDataFieldMessage = (field: string): string =>
  `${field} 为受保护字段，不允许通过主数据接口修改`;
