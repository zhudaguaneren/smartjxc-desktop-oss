import axios from 'axios';
import { parseAuthenticatedUser } from '@shared/contracts/auth.ts';
import request, { refreshUserAccessToken } from '../utils/request';
import { useUserStore } from '../stores/userStore';
import { CUSTOMER_PORTAL_STORAGE_KEY, LEGACY_CUSTOMER_PORTAL_STORAGE_KEYS, removeStorageEntries } from './storageKeys';

let restoring: Promise<void> | null = null;
const isUnauthenticated = (error: unknown) => axios.isAxiosError(error) && error.response?.status === 401;

function clearRetiredPortalStorage(): void {
  try {
    removeStorageEntries(typeof window !== 'undefined' ? window.localStorage : undefined,
      CUSTOMER_PORTAL_STORAGE_KEY, LEGACY_CUSTOMER_PORTAL_STORAGE_KEYS);
  } catch {
    // 浏览器禁用存储时，旧门户缓存清理失败不能阻止管理端恢复；认证不读取这些缓存。
  }
}

// 页面刷新只恢复管理端会话，不从浏览器存储恢复任何访问令牌。
export function restoreBrowserSessions(): Promise<void> {
  clearRetiredPortalStorage();
  if (restoring) return restoring;
  const restoreUser = async () => {
    if (useUserStore.getState().token) return;
    try {
      const response = await request.post('/auth/refresh', undefined, { skipAuthRefresh: true, silentError: true }) as unknown as
        { data: { token: string; user: unknown } };
      if (!response.data?.token) throw new Error('登录会话响应无效');
      useUserStore.getState().restoreSession(response.data.token, parseAuthenticatedUser(response.data.user));
    } catch (error) {
      if (!isUnauthenticated(error)) throw error;
      useUserStore.getState().logout();
    }
  };
  restoring = restoreUser().finally(() => { restoring = null; });
  return restoring;
}

const expiresSoon = (token: string | null): boolean => {
  if (!token) return false;
  try {
    const decoded = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return typeof decoded.exp === 'number' && decoded.exp * 1000 <= Date.now() + 2 * 60 * 1000;
  } catch { return false; }
};

// 即使暂时没有业务查询，也会在访问令牌到期前通过 HTTP 换发。
export async function refreshExpiringBrowserSessions(): Promise<void> {
  clearRetiredPortalStorage();
  if (expiresSoon(useUserStore.getState().token)) await refreshUserAccessToken();
}
