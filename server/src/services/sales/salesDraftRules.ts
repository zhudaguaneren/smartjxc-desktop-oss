export type SalesOrderItemPayload = {
  itemId?: number;
  productId: number;
  quantity: number;
  price: number;
  remark?: string;
  itemRemark?: string;
  deliveryAddressId?: number;
  snapshot_branch_name?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  snapshot_address?: string;
};

export type CreateSalesOrderPayload = {
  customerId: number;
  items: SalesOrderItemPayload[];
  remark?: string;
  snapshot_customer_address?: string;
  needSplitDelivery?: boolean;
};

const toFiniteNumber = (value: unknown): number | null => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (
    typeof value === 'string' &&
    !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())
  ) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

export const toInteger = (value: unknown): number | null => {
  const numeric = toFiniteNumber(value);
  return numeric !== null && Number.isSafeInteger(numeric) ? numeric : null;
};

export const validateSalesOrderItems = (
  items: unknown,
): { ok: true; items: SalesOrderItemPayload[] } | { ok: false; message: string } => {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, message: '请添加商品' };
  }

  const normalizedItems: SalesOrderItemPayload[] = [];
  for (const item of items) {
    if (!isRecord(item)) {
      return { ok: false, message: '商品明细格式无效' };
    }

    const productId = toInteger(item.productId);
    const quantity = toFiniteNumber(item.quantity);
    const price = toFiniteNumber(item.price);

    if (productId === null || productId <= 0) {
      return { ok: false, message: '商品ID必须为正整数' };
    }
    if (quantity === null || quantity <= 0) {
      return { ok: false, message: '商品数量必须大于0' };
    }
    if (price === null || price < 0) {
      return { ok: false, message: '商品价格不能小于0' };
    }
    const normalized = { ...item, productId, quantity, price };
    for (const key of ['itemId', 'deliveryAddressId', 'sourceAdvanceDeliveryItemId'] as const) {
      if (item[key] === undefined) continue;
      const id = toInteger(item[key]);
      if (id === null || id <= 0) {
        return { ok: false, message: `${key}必须为正整数` };
      }
      Object.assign(normalized, { [key]: id });
    }
    normalizedItems.push(normalized);
  }

  return { ok: true, items: normalizedItems };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
