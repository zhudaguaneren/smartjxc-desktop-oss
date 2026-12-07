import { create } from 'zustand';
import { useUserStore } from './userStore';
import {
  DEFAULT_USER_PREFERENCES,
  fetchUserPreferences,
  resetUserPreferences,
  resolveUserPreferences,
  updateUserPreferences,
  type UserPreferences,
  type UserPreferenceOverrides,
  type UserPreferenceResponse,
} from '../services/userPreferences';
import { normalizeUserPreferenceInput } from '../lib/userPreferencesCore';
import {
  LEGACY_USER_PREFERENCES_STORAGE_KEYS,
  USER_PREFERENCES_STORAGE_KEY,
} from '../lib/storageKeys';

interface UserPreferenceState {
  systemDefaults: UserPreferences;
  userOverrides: UserPreferenceOverrides;
  resolvedPreferences: UserPreferences;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  fetchPreferences: () => Promise<void>;
  savePreferences: (overrides: UserPreferenceOverrides) => Promise<void>;
  resetPreferences: () => Promise<void>;
}

interface PreferenceApi {
  fetch: () => Promise<UserPreferenceResponse>;
  save: (overrides: UserPreferenceOverrides) => Promise<UserPreferenceResponse>;
  reset: () => Promise<UserPreferenceResponse>;
}
interface SessionSource {
  getState: () => {
    token: string | null;
    user: { id: number } | null;
    aiSessionRevision?: number;
  };
  subscribe: (listener: () => void) => () => void;
}

// 仅缓存本次登录已确认的服务端状态；未保存草稿由页面持有。
export function createUserPreferenceStore(
  api: PreferenceApi,
  session: SessionSource,
) {
  const getSessionKey = () => {
    const { user, token, aiSessionRevision } = session.getState();
    return token && user ? `${user.id}:${aiSessionRevision || 0}` : null;
  };
  let sessionKey = getSessionKey();
  let revision = 0;
  let fetchPromise: Promise<void> | null = null;
  const initialState = () => ({
    systemDefaults: DEFAULT_USER_PREFERENCES,
    userOverrides: {},
    resolvedPreferences: DEFAULT_USER_PREFERENCES,
    loading: false,
    loaded: false,
    error: null,
  });
  const store = create<UserPreferenceState>((set) => {
    const run = async (
      operation: () => Promise<UserPreferenceResponse>,
      propagate: boolean,
    ) => {
      if (!getSessionKey()) {
        if (propagate) throw new Error('请先登录后再保存偏好');
        return;
      }
      const requestRevision = ++revision;
      set({ loading: true, error: null });
      try {
        const response = await operation();
        if (requestRevision !== revision) {
          if (propagate) throw new Error('登录状态已变化，请重新打开偏好设置');
          return;
        }
        if (!response.success || !response.data)
          throw new Error(response.message || '偏好同步失败，请重试');
        const systemDefaults = resolveUserPreferences(
          DEFAULT_USER_PREFERENCES,
          response.data.systemDefaults,
        );
        const userOverrides = normalizeUserPreferenceInput(
          response.data.userOverrides,
        );
        set({
          systemDefaults,
          userOverrides,
          resolvedPreferences: resolveUserPreferences(
            systemDefaults,
            userOverrides,
          ),
          loaded: true,
        });
      } catch (error) {
        if (requestRevision === revision)
          set({
            error:
              error instanceof Error ? error.message : '偏好同步失败，请重试',
          });
        if (propagate) throw error;
      } finally {
        if (requestRevision === revision) set({ loading: false });
      }
    };
    return {
      ...initialState(),
      fetchPreferences: () => {
        if (fetchPromise) return fetchPromise;
        const pending = run(api.fetch, false);
        fetchPromise = pending;
        void pending.finally(() => {
          if (fetchPromise === pending) fetchPromise = null;
        });
        return pending;
      },
      savePreferences: (overrides) =>
        run(() => api.save(normalizeUserPreferenceInput(overrides)), true),
      resetPreferences: () => run(api.reset, true),
    };
  });
  const unsubscribe = session.subscribe(() => {
    const nextKey = getSessionKey();
    if (nextKey === sessionKey) return;
    sessionKey = nextKey;
    revision++;
    fetchPromise = null;
    store.setState(initialState());
  });
  return { store, unsubscribe };
}

// 旧缓存没有账号归属，不再恢复；账号偏好仍从服务器获取。
try {
  if (typeof window !== 'undefined') {
    [
      USER_PREFERENCES_STORAGE_KEY,
      ...LEGACY_USER_PREFERENCES_STORAGE_KEYS,
    ].forEach((key) => window.localStorage.removeItem(key));
  }
} catch {
  /* 禁用本地存储不影响账号偏好。 */
}

export const useUserPreferenceStore = createUserPreferenceStore(
  {
    fetch: fetchUserPreferences,
    save: updateUserPreferences,
    reset: resetUserPreferences,
  },
  useUserStore,
).store;
