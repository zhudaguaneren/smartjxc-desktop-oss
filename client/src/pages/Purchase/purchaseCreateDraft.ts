import type { SupplierBindingOption } from '@shared/types/purchase-flow';

import {
  type StorageLike,
  getPersistedStorageValue,
  persistStorageValue,
  removeStorageEntries,
} from '../../lib/storageKeys';

export const PURCHASE_CREATE_DRAFT_STORAGE_KEY = 'smartjxc-purchase-create-drafts-v1';
export const PURCHASE_CREATE_DRAFT_VERSION = 1;

// 旧草稿没有账号归属，不能安全迁移给当前登录账号。
export const scopePurchaseDraftStorage = (storage: StorageLike, owner: string): StorageLike => {
  storage?.removeItem(PURCHASE_CREATE_DRAFT_STORAGE_KEY);
  if (!storage || !owner) return null;
  const scopedKey = (key: string) => `${key}:owner:${encodeURIComponent(owner)}`;
  return {
    getItem: (key) => storage.getItem(scopedKey(key)),
    setItem: (key, value) => storage.setItem(scopedKey(key), value),
    removeItem: (key) => storage.removeItem(scopedKey(key)),
  };
};


export type PurchaseCreateDraftMode = 'manual' | 'linked-sales';

export interface PurchaseCreateDraftItem {
  productId: number;
  name?: string;
  code?: string;
  unit?: string;
  quantity: number;
  price: number | null;
  pendingPurchaseQty?: number;
  purchaseSelected?: boolean;
  stockQty?: number;
  taxRate?: number | string;
  selectedSupplierId?: number | null;
  supplierBindings?: SupplierBindingOption[];
}

export interface PurchaseCreateDraft {
  version: number;
  key: string;
  mode: PurchaseCreateDraftMode;
  salesOrderId: number | null;
  selectedSupplierId: number | null;
  remark: string;
  paymentTerms: string;
  dueDate: string | null;
  savedAt: string;
  items: PurchaseCreateDraftItem[];
}

type PurchaseCreateDraftMap = Record<string, PurchaseCreateDraft>;

type PurchaseCreateDraftKeyOptions = {
  salesOrderId?: number | string | null;
};

type MergeableDraftItem = {
  productId: number;
  quantity: number;
  price: number | null;
  taxRate?: number | string;
  selectedSupplierId?: number | null;
  supplierBindings: SupplierBindingOption[];
};

const toFiniteNumber = (value: unknown): number | null => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toNullableString = (value: unknown): string | null => (
  typeof value === 'string' ? value : null
);

const isDraftMode = (value: unknown): value is PurchaseCreateDraftMode => (
  value === 'manual' || value === 'linked-sales'
);

const isValidDraftItem = (value: unknown): value is PurchaseCreateDraftItem => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const item = value as Partial<PurchaseCreateDraftItem>;
  const productId = toFiniteNumber(item.productId);
  const quantity = toFiniteNumber(item.quantity);
  const price = item.price === null ? null : toFiniteNumber(item.price);
  const selectedSupplierId = item.selectedSupplierId == null
    ? null
    : toFiniteNumber(item.selectedSupplierId);

  return (
    productId !== null
    && quantity !== null
    && (item.price === null || price !== null)
    && (item.selectedSupplierId == null || selectedSupplierId !== null)
  );
};

const parseDraft = (value: unknown): PurchaseCreateDraft | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const draft = value as Partial<PurchaseCreateDraft>;
  if (
    draft.version !== PURCHASE_CREATE_DRAFT_VERSION
    || typeof draft.key !== 'string'
    || !isDraftMode(draft.mode)
    || typeof draft.remark !== 'string'
    || typeof draft.paymentTerms !== 'string'
    || toNullableString(draft.savedAt) === null
    || !Array.isArray(draft.items)
  ) {
    return null;
  }

  const salesOrderId = draft.salesOrderId == null ? null : toFiniteNumber(draft.salesOrderId);
  const selectedSupplierId = draft.selectedSupplierId == null
    ? null
    : toFiniteNumber(draft.selectedSupplierId);
  const dueDate = draft.dueDate == null ? null : toNullableString(draft.dueDate);
  const savedAt = toNullableString(draft.savedAt);

  if (
    (draft.salesOrderId != null && salesOrderId === null)
    || (draft.selectedSupplierId != null && selectedSupplierId === null)
    || (draft.dueDate != null && dueDate === null)
    || savedAt === null
  ) {
    return null;
  }

  const items = draft.items.filter(isValidDraftItem);
  if (items.length !== draft.items.length) {
    return null;
  }

  return {
    version: draft.version,
    key: draft.key,
    mode: draft.mode,
    salesOrderId,
    selectedSupplierId,
    remark: draft.remark,
    paymentTerms: draft.paymentTerms,
    dueDate,
    savedAt,
    items: items.map((item) => {
      const normalizedBindings = Array.isArray(item.supplierBindings)
        ? item.supplierBindings
          .map((binding) => {
            if (!binding || typeof binding !== 'object') {
              return null;
            }

            const supplierId = toFiniteNumber((binding as Partial<SupplierBindingOption>).id);
            const supplierName = (binding as Partial<SupplierBindingOption>).name;
            if (supplierId === null || typeof supplierName !== 'string') {
              return null;
            }

            return {
              id: supplierId,
              name: supplierName,
            } satisfies SupplierBindingOption;
          })
          .filter((binding): binding is SupplierBindingOption => Boolean(binding))
        : undefined;
      const stockQty = toFiniteNumber(item.stockQty);
      const pendingPurchaseQty = toFiniteNumber(item.pendingPurchaseQty);
      return {
        productId: Number(item.productId),
        quantity: Number(item.quantity),
        price: item.price == null ? null : Number(item.price),
        ...(pendingPurchaseQty !== null ? { pendingPurchaseQty } : {}),
        ...(typeof item.purchaseSelected === 'boolean'
          ? { purchaseSelected: item.purchaseSelected }
          : {}),
        ...(typeof item.name === 'string' ? { name: item.name } : {}),
        ...(typeof item.code === 'string' ? { code: item.code } : {}),
        ...(typeof item.unit === 'string' ? { unit: item.unit } : {}),
        ...(stockQty !== null ? { stockQty } : {}),
        ...(item.taxRate !== undefined ? { taxRate: item.taxRate } : {}),
        ...(item.selectedSupplierId == null
          ? { selectedSupplierId: null }
          : { selectedSupplierId: Number(item.selectedSupplierId) }),
        ...(normalizedBindings !== undefined ? { supplierBindings: normalizedBindings } : {}),
      };
    }),
  };
};

const getDraftMap = (storage: StorageLike): PurchaseCreateDraftMap => {
  const rawValue = getPersistedStorageValue(storage, PURCHASE_CREATE_DRAFT_STORAGE_KEY);
  if (!rawValue) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }

    const entries = Object.entries(parsed)
      .map(([key, value]) => {
        const draft = parseDraft(value);
        return draft ? [key, draft] : null;
      })
      .filter((entry): entry is [string, PurchaseCreateDraft] => Boolean(entry));

    return Object.fromEntries(entries);
  } catch {
    return {};
  }
};

const setDraftMap = (storage: StorageLike, draftMap: PurchaseCreateDraftMap): void => {
  if (Object.keys(draftMap).length === 0) {
    removeStorageEntries(storage, PURCHASE_CREATE_DRAFT_STORAGE_KEY);
    return;
  }

  persistStorageValue(storage, PURCHASE_CREATE_DRAFT_STORAGE_KEY, JSON.stringify(draftMap));
};

export function buildPurchaseCreateDraftKey({
  salesOrderId,
}: PurchaseCreateDraftKeyOptions): string {
  const normalizedSalesOrderId = toFiniteNumber(salesOrderId);
  return normalizedSalesOrderId ? `linked-sales:${normalizedSalesOrderId}` : 'manual';
}

export function getPurchaseCreateDraft(
  storage: StorageLike,
  key: string,
): PurchaseCreateDraft | null {
  return getDraftMap(storage)[key] ?? null;
}

export function hasPurchaseCreateDraft(storage: StorageLike, key: string): boolean {
  return getPurchaseCreateDraft(storage, key) !== null;
}

export function setPurchaseCreateDraft(storage: StorageLike, draft: PurchaseCreateDraft): void {
  const draftMap = getDraftMap(storage);
  draftMap[draft.key] = draft;
  setDraftMap(storage, draftMap);
}

export function clearPurchaseCreateDraft(storage: StorageLike, key: string): void {
  const draftMap = getDraftMap(storage);
  delete draftMap[key];
  setDraftMap(storage, draftMap);
}

export function mergePurchaseCreateDraftItems<T extends MergeableDraftItem>(
  currentItems: T[],
  draftItems: PurchaseCreateDraftItem[],
): T[] {
  const draftByProductId = new Map(
    draftItems.map((item) => [Number(item.productId), item] as const),
  );

  return currentItems.map((item) => {
    const draftItem = draftByProductId.get(Number(item.productId));
    if (!draftItem) {
      return item;
    }

    const draftQuantity = toFiniteNumber(draftItem.quantity);
    const draftPrice = draftItem.price == null ? null : toFiniteNumber(draftItem.price);
    const draftTaxRate = draftItem.taxRate == null ? null : toFiniteNumber(draftItem.taxRate);
    const draftSelectedSupplierId = draftItem.selectedSupplierId == null
      ? null
      : toFiniteNumber(draftItem.selectedSupplierId);
    const currentBindingIds = new Set(
      (item.supplierBindings || []).map((binding) => Number(binding.id)),
    );

    return {
      ...item,
      quantity: draftQuantity ?? item.quantity,
      price: draftItem.price == null ? null : (draftPrice ?? item.price),
      taxRate: draftTaxRate ?? item.taxRate,
      ...(typeof draftItem.purchaseSelected === 'boolean'
        ? { purchaseSelected: draftItem.purchaseSelected }
        : {}),
      selectedSupplierId:
        draftSelectedSupplierId !== null && currentBindingIds.has(draftSelectedSupplierId)
          ? draftSelectedSupplierId
          : item.selectedSupplierId,
    };
  });
}
