import Decimal from 'decimal.js';

const MAX_SIGNED_INTEGER = 2147483647;
const MAX_PRICE = new Decimal('99999999.99');
const MAX_AMOUNT = new Decimal('9999999999.99');

export class QuotePayloadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotePayloadValidationError';
  }
}

export type NormalizedQuoteItem = {
  productId: number;
  quantity: number;
  price: number;
  amount: number;
};

export type NormalizedQuoteItems = {
  items: NormalizedQuoteItem[];
  totalAmount: number;
};

type UnknownRecord = Record<string, unknown>;

export const normalizeQuoteContact = (
  contactPerson: unknown,
  contactPhone: unknown,
): { contactPerson?: string; contactPhone?: string } => {
  const normalizeField = (value: unknown, label: string, maxLength: number): string | undefined => {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || Array.from(value).length > maxLength) {
      throw new QuotePayloadValidationError(`${label}必须是长度不超过${maxLength}个字符的字符串`);
    }
    return value;
  };

  return {
    contactPerson: normalizeField(contactPerson, '联系人', 50),
    contactPhone: normalizeField(contactPhone, '联系电话', 20),
  };
};

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPositiveDatabaseInteger = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  value <= MAX_SIGNED_INTEGER;

const parseRequestPrice = (value: unknown): Decimal | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;

  try {
    const price = new Decimal(String(value));
    return price.gt(0) && price.lte(MAX_PRICE) && price.decimalPlaces() <= 2 ? price : null;
  } catch {
    return null;
  }
};

const parsePersistedDecimal = (
  value: unknown,
  maximum: Decimal,
  allowZero = false,
): Decimal | null => {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'number' && !Number.isFinite(value)) ||
    (typeof value === 'string' && !/^\d+(?:\.\d+)?$/.test(value))
  ) {
    return null;
  }

  try {
    const decimal = new Decimal(String(value));
    const minimumAccepted = allowZero ? decimal.gte(0) : decimal.gt(0);
    return minimumAccepted && decimal.lte(maximum) && decimal.decimalPlaces() <= 2 ? decimal : null;
  } catch {
    return null;
  }
};

const toMoneyNumber = (value: Decimal): number =>
  Number(value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));

const calculateLineAmount = (price: Decimal, quantity: number): Decimal =>
  price.mul(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export const normalizeQuoteItems = (rawItems: unknown): NormalizedQuoteItems => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new QuotePayloadValidationError('报价单明细不能为空');
  }

  const items: NormalizedQuoteItem[] = [];
  let totalAmount = new Decimal(0);

  rawItems.forEach((rawItem, index) => {
    if (!isRecord(rawItem)) {
      throw new QuotePayloadValidationError(`第${index + 1}行报价明细格式不正确`);
    }

    if (!isPositiveDatabaseInteger(rawItem.productId)) {
      throw new QuotePayloadValidationError(`第${index + 1}行商品ID必须是正整数`);
    }

    if (!isPositiveDatabaseInteger(rawItem.quantity)) {
      throw new QuotePayloadValidationError(`第${index + 1}行数量必须是正整数`);
    }

    const price = parseRequestPrice(rawItem.price);
    if (!price) {
      throw new QuotePayloadValidationError(`第${index + 1}行单价必须是精度不超过2位的正数`);
    }

    const amount = calculateLineAmount(price, rawItem.quantity);
    if (!amount.isFinite() || amount.lte(0) || amount.gt(MAX_AMOUNT)) {
      throw new QuotePayloadValidationError(`第${index + 1}行明细金额超出允许范围`);
    }

    totalAmount = totalAmount.add(amount);
    if (!totalAmount.isFinite() || totalAmount.gt(MAX_AMOUNT)) {
      throw new QuotePayloadValidationError('报价总金额超出允许范围');
    }

    items.push({
      productId: rawItem.productId,
      quantity: rawItem.quantity,
      price: toMoneyNumber(price),
      amount: toMoneyNumber(amount),
    });
  });

  return {
    items,
    totalAmount: toMoneyNumber(totalAmount),
  };
};

export const validatePersistedQuoteItems = (
  rawItems: unknown,
  rawTotalAmount: unknown,
): NormalizedQuoteItems => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new QuotePayloadValidationError('历史报价明细数据非法');
  }

  const items: NormalizedQuoteItem[] = [];
  let totalAmount = new Decimal(0);

  for (const rawItem of rawItems) {
    if (
      !isRecord(rawItem) ||
      !isPositiveDatabaseInteger(rawItem.productId) ||
      !isPositiveDatabaseInteger(rawItem.quantity)
    ) {
      throw new QuotePayloadValidationError('历史报价明细数据非法');
    }

    const price = parsePersistedDecimal(rawItem.price, MAX_PRICE);
    const storedAmount = parsePersistedDecimal(rawItem.amount, MAX_AMOUNT);
    if (!price || !storedAmount) {
      throw new QuotePayloadValidationError('历史报价明细数据非法');
    }

    const calculatedAmount = calculateLineAmount(price, rawItem.quantity);
    if (
      !calculatedAmount.isFinite() ||
      calculatedAmount.lte(0) ||
      calculatedAmount.gt(MAX_AMOUNT)
    ) {
      throw new QuotePayloadValidationError('历史报价明细数据非法');
    }

    if (!storedAmount.eq(calculatedAmount)) {
      throw new QuotePayloadValidationError('历史明细金额不一致');
    }

    totalAmount = totalAmount.add(calculatedAmount);
    if (!totalAmount.isFinite() || totalAmount.gt(MAX_AMOUNT)) {
      throw new QuotePayloadValidationError('历史报价明细数据非法');
    }

    items.push({
      productId: rawItem.productId,
      quantity: rawItem.quantity,
      price: toMoneyNumber(price),
      amount: toMoneyNumber(calculatedAmount),
    });
  }

  const storedTotalAmount = parsePersistedDecimal(rawTotalAmount, MAX_AMOUNT);
  if (!storedTotalAmount) {
    throw new QuotePayloadValidationError('历史报价总金额数据非法');
  }

  if (!storedTotalAmount.eq(totalAmount)) {
    throw new QuotePayloadValidationError('历史报价总金额与明细不一致');
  }

  return {
    items,
    totalAmount: toMoneyNumber(totalAmount),
  };
};
