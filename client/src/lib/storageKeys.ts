export const USER_STORAGE_KEY = 'smartjxc-user-storage';
export const LEGACY_USER_STORAGE_KEYS = ['huatongoffice-user-storage'] as const;

export const USER_PREFERENCES_STORAGE_KEY = 'smartjxc-user-preferences';
export const LEGACY_USER_PREFERENCES_STORAGE_KEYS = ['huatongoffice-user-preferences'] as const;

export const AI_CHAT_SESSION_STORAGE_KEY = 'smartjxc-ai-chat-session-v1';
export const LEGACY_AI_CHAT_SESSION_STORAGE_KEYS = ['huatongoffice-ai-chat-session-v1'] as const;

export const AI_ANALYSIS_PREFERENCES_STORAGE_KEY = 'smartjxc-ai-analysis-preferences-v1';
export const LEGACY_AI_ANALYSIS_PREFERENCES_STORAGE_KEYS = [
  'huatongoffice-ai-analysis-preferences-v1',
] as const;

export const AI_ANALYSIS_RESULT_SNAPSHOTS_STORAGE_KEY =
  'smartjxc-ai-analysis-result-snapshots-v1';
export const LEGACY_AI_ANALYSIS_RESULT_SNAPSHOTS_STORAGE_KEYS = [
  'huatongoffice-ai-analysis-result-snapshots-v1',
] as const;

export const CUSTOMER_PORTAL_STORAGE_KEY = 'smartjxc-customer-portal-storage';
export const LEGACY_CUSTOMER_PORTAL_STORAGE_KEYS = ['huatongoffice-customer-portal-storage'] as const;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;

export function getPersistedStorageValue(
  storage: StorageLike,
  primaryKey: string,
  legacyKeys: readonly string[] = [],
): string | null {
  const currentValue = storage?.getItem(primaryKey) ?? null;
  if (currentValue !== null) {
    legacyKeys.forEach((legacyKey) => {
      if (legacyKey !== primaryKey) {
        storage?.removeItem(legacyKey);
      }
    });
    return currentValue;
  }

  for (const legacyKey of legacyKeys) {
    const legacyValue = storage?.getItem(legacyKey) ?? null;
    if (legacyValue === null) {
      continue;
    }

    storage?.setItem(primaryKey, legacyValue);
    storage?.removeItem(legacyKey);
    return legacyValue;
  }

  return null;
}

export function persistStorageValue(
  storage: StorageLike,
  primaryKey: string,
  value: string,
  legacyKeys: readonly string[] = [],
): void {
  storage?.setItem(primaryKey, value);
  legacyKeys.forEach((legacyKey) => {
    if (legacyKey !== primaryKey) {
      storage?.removeItem(legacyKey);
    }
  });
}

export function removeStorageEntries(
  storage: StorageLike,
  primaryKey: string,
  legacyKeys: readonly string[] = [],
): void {
  storage?.removeItem(primaryKey);
  legacyKeys.forEach((legacyKey) => {
    if (legacyKey !== primaryKey) {
      storage?.removeItem(legacyKey);
    }
  });
}

export function migrateLegacyStorageKeys(
  primaryKey: string,
  legacyKeys: readonly string[] = [],
  storage: StorageLike = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  void getPersistedStorageValue(storage, primaryKey, legacyKeys);
}
