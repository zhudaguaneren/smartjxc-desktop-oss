import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';

export const PURCHASE_CREATION_MUTATION_ACTION = 'purchase_create';
export const SALES_CREATION_MUTATION_ACTION = 'sales_create';

export type CreationMutationAction =
  | typeof PURCHASE_CREATION_MUTATION_ACTION
  | typeof SALES_CREATION_MUTATION_ACTION;

export const isCreationMutationAction = (action: unknown): action is CreationMutationAction =>
  action === PURCHASE_CREATION_MUTATION_ACTION || action === SALES_CREATION_MUTATION_ACTION;

export const MUTATION_REQUEST_ACTIONS = [
  'sales_return',
  'purchase_return',
  'customer_refund',
  'supplier_refund',
  PURCHASE_CREATION_MUTATION_ACTION,
  SALES_CREATION_MUTATION_ACTION,
] as const;
export type MutationRequestAction = (typeof MUTATION_REQUEST_ACTIONS)[number];
export type MutationRequestResult = {
  orderId: number;
  orderNo: string;
  amount?: number;
  returnAmount?: number;
  isFullReturn?: boolean;
  refundAmount?: number;
  refundableAmount?: number;
};

export type CreationMutationResult = {
  orderId: number;
  orderNo: string;
  deleted?: true;
};

export const isCreationMutationResult = (
  input: unknown,
  amount: unknown,
): input is CreationMutationResult => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const result = input as Record<string, unknown>;
  const hasDeleted = Object.prototype.hasOwnProperty.call(result, 'deleted');
  return (
    (amount === 0 || amount === '0' || amount === '0.0' || amount === '0.00') &&
    Object.keys(result).length === (hasDeleted ? 3 : 2) &&
    Object.prototype.hasOwnProperty.call(result, 'orderId') &&
    Number.isSafeInteger(result.orderId) &&
    Number(result.orderId) > 0 &&
    Object.prototype.hasOwnProperty.call(result, 'orderNo') &&
    typeof result.orderNo === 'string' &&
    result.orderNo.length > 0 &&
    result.orderNo.length <= 50 &&
    result.orderNo.trim() === result.orderNo &&
    (!hasDeleted || result.deleted === true)
  );
};

export type PurchaseCreationMutationResult = CreationMutationResult;
export const isPurchaseCreationMutationResult = isCreationMutationResult;

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
};

export const hashMutationRequest = (
  action: MutationRequestAction,
  targetId: number,
  payload: unknown,
): string =>
  createHash('sha256')
    .update(JSON.stringify(canonical({ action, targetId, payload })))
    .digest('hex');

export const mutationResultAmount = (
  action: MutationRequestAction,
  result: MutationRequestResult,
): number =>
  isCreationMutationAction(action)
    ? 0
    : Number(action.endsWith('_return') ? result.returnAmount : result.amount);

export const isValidMutationResult = (
  action: MutationRequestAction,
  input: unknown,
  amount: unknown,
): input is MutationRequestResult => {
  if (isCreationMutationAction(action)) {
    return isCreationMutationResult(input, amount);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const result = input as MutationRequestResult;
  const money = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    new Decimal(value).decimalPlaces() <= 2 &&
    new Decimal(value).lte('9999999999.99');
  if (
    !Number.isSafeInteger(result.orderId) ||
    result.orderId <= 0 ||
    typeof result.orderNo !== 'string' ||
    !result.orderNo
  )
    return false;
  if (action.endsWith('_return')) {
    if (
      !money(result.returnAmount) ||
      typeof result.isFullReturn !== 'boolean' ||
      !money(result.refundAmount) ||
      !money(result.refundableAmount)
    )
      return false;
  } else if (!money(result.amount) || result.amount <= 0) return false;
  try {
    return new Decimal(String(amount)).equals(mutationResultAmount(action, result));
  } catch {
    return false;
  }
};
