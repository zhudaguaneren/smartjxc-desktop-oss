import { serializePurchaseRequestPayload as serializeRequestPayload } from './purchaseIdempotency';

type RecoveryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type OrdinaryOrderIdentity = Readonly<{ id: number; orderNo: string }>;
export type OrdinaryOrderRecoveryLease = Readonly<{
  userId: number;
  key: string;
  fingerprint: string;
  order?: OrdinaryOrderIdentity;
}>;

type StoredOrder = Omit<OrdinaryOrderRecoveryLease, 'userId'> & { version: 1 };

const digestPattern = /^[0-9a-f]{64}$/;
const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function fingerprintPayload(serialized: string): Promise<string> {
  const bytes = new TextEncoder().encode(serialized);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input);
}

function isOrder(input: unknown): input is OrdinaryOrderIdentity {
  return (
    isRecord(input) &&
    typeof input.id === 'number' &&
    Number.isSafeInteger(input.id) &&
    input.id > 0 &&
    typeof input.orderNo === 'string' &&
    input.orderNo.length > 0 &&
    input.orderNo.length <= 50 &&
    input.orderNo.trim() === input.orderNo
  );
}

function asLease(userId: number, record: StoredOrder): OrdinaryOrderRecoveryLease {
  return Object.freeze({
    userId,
    key: record.key,
    fingerprint: record.fingerprint,
    ...(record.order === undefined ? {} : { order: record.order }),
  });
}

function matchesKey(record: StoredOrder, lease: OrdinaryOrderRecoveryLease): boolean {
  return record.key === lease.key && record.fingerprint === lease.fingerprint;
}

function matchesOrder(
  left: OrdinaryOrderIdentity | undefined,
  right: OrdinaryOrderIdentity | undefined,
): boolean {
  return left?.id === right?.id && left?.orderNo === right?.orderNo;
}

export type OrdinaryOrderRecoveryOptions = {
  getStorage?: () => RecoveryStorage | undefined;
  createKey?: () => string;
};

type RecoveryPolicy = Readonly<{
  storagePrefix: string;
  keyPrefix: string;
  messages: Readonly<{
    unavailable: string;
    invalid: string;
    accountRequired: string;
    previousOrderPending: string;
    invalidOrderIdentity: string;
  }>;
}>;

/** 同源账号元数据。同步读改写只约束同一执行上下文，不提供跨标签事务锁。 */
export function createOrdinaryOrderRecovery(
  { storagePrefix, keyPrefix, messages }: RecoveryPolicy,
  {
    getStorage = () => (typeof window === 'undefined' ? undefined : window.localStorage),
    createKey = () => globalThis.crypto.randomUUID(),
  }: OrdinaryOrderRecoveryOptions,
) {
  const unavailable = () => new Error(messages.unavailable);
  const invalid = () => new Error(messages.invalid);
  const isValidKey = (key: string) =>
    key.startsWith(keyPrefix) && keyPattern.test(key.slice(keyPrefix.length));

  function readRecord(storage: RecoveryStorage, storageKey: string): StoredOrder | null {
    let raw: string | null;
    try {
      raw = storage.getItem(storageKey);
    } catch {
      throw unavailable();
    }
    if (raw === null) return null;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw invalid();
    }
    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      typeof parsed.key !== 'string' ||
      !isValidKey(parsed.key) ||
      typeof parsed.fingerprint !== 'string' ||
      !digestPattern.test(parsed.fingerprint) ||
      Object.keys(parsed).some((key) => !['version', 'key', 'fingerprint', 'order'].includes(key))
    ) {
      throw invalid();
    }
    if (!Object.hasOwn(parsed, 'order')) {
      return { version: 1, key: parsed.key, fingerprint: parsed.fingerprint };
    }
    if (!isOrder(parsed.order) || Object.keys(parsed.order).length !== 2) throw invalid();
    return {
      version: 1,
      key: parsed.key,
      fingerprint: parsed.fingerprint,
      order: Object.freeze({ id: parsed.order.id, orderNo: parsed.order.orderNo }),
    };
  }

  function storeRecord(storage: RecoveryStorage, storageKey: string, record: StoredOrder) {
    const raw = JSON.stringify(record);
    try {
      storage.setItem(storageKey, raw);
      if (storage.getItem(storageKey) !== raw) throw unavailable();
    } catch {
      throw unavailable();
    }
  }

  const locate = (userId: number) => {
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new Error(messages.accountRequired);
    }
    let storage: RecoveryStorage | undefined;
    try {
      storage = getStorage();
    } catch {
      throw unavailable();
    }
    if (!storage) throw unavailable();
    return { storage, storageKey: `${storagePrefix}${userId}` };
  };

  return {
    read(userId: number): OrdinaryOrderRecoveryLease | null {
      const { storage, storageKey } = locate(userId);
      const current = readRecord(storage, storageKey);
      return current ? asLease(userId, current) : null;
    },

    async acquire(userId: number, payload: object) {
      const { storage, storageKey } = locate(userId);
      let fingerprint: string;
      try {
        fingerprint = await fingerprintPayload(serializeRequestPayload(payload));
      } catch {
        throw unavailable();
      }

      // 摘要计算后再读取；从读取到保存没有 await，同页并发会复用已保存的键。
      const current = readRecord(storage, storageKey);
      if (current) {
        if (current.fingerprint !== fingerprint) {
          throw new Error(messages.previousOrderPending);
        }
        return { lease: asLease(userId, current), fresh: false };
      }

      let key: string;
      try {
        key = `${keyPrefix}${createKey()}`;
      } catch {
        throw unavailable();
      }
      if (!isValidKey(key)) throw unavailable();
      const record: StoredOrder = { version: 1, key, fingerprint };
      storeRecord(storage, storageKey, record);
      return { lease: asLease(userId, record), fresh: true };
    },

    rememberOrder(lease: OrdinaryOrderRecoveryLease, order: unknown): OrdinaryOrderRecoveryLease {
      if (!isOrder(order)) throw new Error(messages.invalidOrderIdentity);
      const { userId } = lease;
      const { storage, storageKey } = locate(userId);
      const current = readRecord(storage, storageKey);
      if (!current || !matchesKey(current, lease)) throw invalid();
      if (current.order) {
        if (!matchesOrder(current.order, order)) throw invalid();
        return asLease(userId, current);
      }

      // 只保存回执身份，不能把完整单据、认证数据或其他字段带入存储。
      const record: StoredOrder = {
        ...current,
        order: Object.freeze({ id: order.id, orderNo: order.orderNo }),
      };
      storeRecord(storage, storageKey, record);
      return asLease(userId, record);
    },

    clear(lease: OrdinaryOrderRecoveryLease): boolean {
      const { storage, storageKey } = locate(lease.userId);
      const current = readRecord(storage, storageKey);
      if (!current || !matchesKey(current, lease) || !matchesOrder(current.order, lease.order)) {
        return false;
      }
      try {
        storage.removeItem(storageKey);
        if (storage.getItem(storageKey) !== null) throw unavailable();
      } catch {
        throw unavailable();
      }
      return true;
    },
  };
}
