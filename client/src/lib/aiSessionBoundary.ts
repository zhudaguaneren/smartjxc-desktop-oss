import {
  AI_CHAT_SESSION_STORAGE_KEY,
  LEGACY_AI_CHAT_SESSION_STORAGE_KEYS,
  AI_ANALYSIS_RESULT_SNAPSHOTS_STORAGE_KEY,
  LEGACY_AI_ANALYSIS_RESULT_SNAPSHOTS_STORAGE_KEYS,
  type StorageLike,
  removeStorageEntries,
} from './storageKeys';
import { subscribeSessionChange } from './sessionBoundary';

const getAIAccountStorageKey = (key: string, userId: number): string => `${key}:user:${userId}`;

const clearLegacyAIStorage = (storage: StorageLike): void => {
  // 历史缓存没有账号归属，不应迁移给任意新登录用户。
  removeStorageEntries(storage, AI_CHAT_SESSION_STORAGE_KEY, LEGACY_AI_CHAT_SESSION_STORAGE_KEYS);
  removeStorageEntries(storage, AI_ANALYSIS_RESULT_SNAPSHOTS_STORAGE_KEY, LEGACY_AI_ANALYSIS_RESULT_SNAPSHOTS_STORAGE_KEYS);
};

function clearAccountStorage(storage: StorageLike, userId: number | undefined): void {
  if (userId === undefined) return;
  storage?.removeItem(getAIAccountStorageKey(AI_CHAT_SESSION_STORAGE_KEY, userId));
  storage?.removeItem(getAIAccountStorageKey(AI_ANALYSIS_RESULT_SNAPSHOTS_STORAGE_KEY, userId));
}

subscribeSessionChange(({ previous, current, restore }) => {
  try {
    const storage = typeof window !== 'undefined' ? window.sessionStorage : undefined;
    clearLegacyAIStorage(storage);
    // 页面刷新保留当前账号的有效缓存，退出、重新登录和权限变更则清理。
    if (!restore) {
      clearAccountStorage(storage, previous?.userId);
      clearAccountStorage(storage, current?.userId);
    }
  } catch {
    // 浏览器禁用存储时仍必须完成会话失效和退出登录。
  }
});
