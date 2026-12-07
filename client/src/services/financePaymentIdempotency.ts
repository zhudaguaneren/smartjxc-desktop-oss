import type { CustomerPaymentRequest, SupplierPaymentRequest, PaymentAllocationResponse } from '../../../shared/contracts/finance-payments';
import type { ApiResponse } from './api';
import { createPurchaseIdempotencyManager, isDefinitivePurchaseRequestError } from './purchaseIdempotency';

type PaymentPayload = CustomerPaymentRequest | SupplierPaymentRequest;
type PaymentPost<Payload extends object = PaymentPayload, Result = PaymentAllocationResponse> = (
  path: string,
  body: Payload,
  config: { headers: { 'Idempotency-Key': string } },
) => Promise<ApiResponse<Result>>;

type PaymentStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const readPendingKeys = (storage: PaymentStorage | undefined, storageKey: string): Record<string, string> => {
  const raw = storage?.getItem(storageKey);
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
    || Object.values(parsed).some((key) => typeof key !== 'string' || !/^[\x21-\x7e]{1,128}$/.test(key))) {
    throw new Error('收付款重试标识异常，请核对流水后处理');
  }
  return parsed as Record<string, string>;
};

/** 复用采购创建的稳定载荷租约；收付款使用独立缓存，并按操作账号隔离。 */
export const createFinancePaymentSender = <Payload extends object = PaymentPayload, Result = PaymentAllocationResponse>(
  post: PaymentPost<Payload, Result>,
  getUserId: () => number | undefined,
  createKey?: () => string,
  getStorage: () => PaymentStorage | undefined = () => typeof window === 'undefined' ? undefined : window.sessionStorage,
) => {
  const manager = createPurchaseIdempotencyManager(createKey);
  return async (path: string, payload: Payload): Promise<ApiResponse<Result>> => {
    const normalized = {
      ...payload,
      ...('salesOrderIds' in payload && Array.isArray(payload.salesOrderIds)
        ? { salesOrderIds: [...payload.salesOrderIds].sort((left, right) => left - right) }
        : {}),
      ...('purchaseOrderIds' in payload && Array.isArray(payload.purchaseOrderIds)
        ? { purchaseOrderIds: [...payload.purchaseOrderIds].sort((left, right) => left - right) }
        : {}),
    };
    const userId = getUserId() || 'anonymous';
    const lease = manager.acquire(`${userId}:${path}`, normalized);
    const storage = getStorage();
    const storageKey = `smartjxc.finance-payment.pending.v1:${userId}`;
    const identity = `${path}\n${lease.fingerprint}`;
    const pending = readPendingKeys(storage, storageKey);
    const idempotencyKey = pending[identity] || lease.key;
    // 必须先保存再发送，才能覆盖页面关闭或刷新时仍在途的请求。
    pending[identity] = idempotencyKey;
    storage?.setItem(storageKey, JSON.stringify(pending));
    const settle = (): void => {
      manager.settle(lease, 'definitive');
      const current = readPendingKeys(storage, storageKey);
      if (current[identity] !== idempotencyKey) return;
      delete current[identity];
      if (Object.keys(current).length) storage?.setItem(storageKey, JSON.stringify(current));
      else storage?.removeItem(storageKey);
    };
    try {
      const response = await post(path, normalized as Payload, { headers: { 'Idempotency-Key': idempotencyKey } });
      settle();
      return response;
    } catch (error) {
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      // 认证、权限、超时和限流的前置拒绝，不能证明此前响应未知的交易没有提交。
      if (status !== undefined && ![401, 403, 408, 429].includes(status) && isDefinitivePurchaseRequestError(error)) settle();
      throw error;
    }
  };
};
