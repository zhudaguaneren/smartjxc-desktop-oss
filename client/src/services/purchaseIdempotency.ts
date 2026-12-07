export type PurchaseRequestOutcome = 'definitive' | 'ambiguous';

export type PurchaseIdempotencyLease = Readonly<{
  scope: string;
  fingerprint: string;
  key: string;
}>;

type KeyFactory = () => string;

const normalizeForStableJson = (value: unknown, inArray = false): unknown => {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return inArray ? null : undefined;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForStableJson(item, true));
  }

  return Object.keys(value as Record<string, unknown>)
    .sort()
    .reduce<Record<string, unknown>>((result, key) => {
      const normalized = normalizeForStableJson((value as Record<string, unknown>)[key]);
      if (normalized !== undefined) {
        result[key] = normalized;
      }
      return result;
    }, {});
};

export const serializePurchaseRequestPayload = (payload: unknown): string =>
  JSON.stringify(normalizeForStableJson(payload)) ?? 'undefined';

const createBrowserUuid = (): string => {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const createPurchaseIdempotencyManager = (createKey: KeyFactory = createBrowserUuid) => {
  const pendingKeys = new Map<string, string>();

  const acquire = (scope: string, payload: unknown): PurchaseIdempotencyLease => {
    const fingerprint = serializePurchaseRequestPayload(payload);
    const requestIdentity = `${scope}\n${fingerprint}`;
    const existingKey = pendingKeys.get(requestIdentity);
    const key = existingKey ?? createKey();
    if (!existingKey) {
      pendingKeys.set(requestIdentity, key);
    }
    return { scope, fingerprint, key };
  };

  const settle = (lease: PurchaseIdempotencyLease, outcome: PurchaseRequestOutcome): void => {
    if (outcome !== 'definitive') {
      return;
    }
    const requestIdentity = `${lease.scope}\n${lease.fingerprint}`;
    if (pendingKeys.get(requestIdentity) === lease.key) {
      pendingKeys.delete(requestIdentity);
    }
  };

  return { acquire, settle };
};

type HttpLikeError = {
  response?: { status?: unknown };
  request?: unknown;
};

export const isDefinitivePurchaseRequestError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return true;
  }
  const candidate = error as HttpLikeError;
  const status = candidate.response?.status;
  if (typeof status === 'number') {
    return status >= 400 && status < 500;
  }
  if (candidate.response || candidate.request) {
    return false;
  }
  return true;
};

export const purchaseIdempotencyManager = createPurchaseIdempotencyManager();
