import axios, { AxiosHeaders, type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { message } from 'antd';
import { useUserStore } from '../stores/userStore';
import { parseAuthenticatedUser } from '@shared/contracts/auth.ts';
import { getSessionRevision } from '../lib/sessionBoundary';
import {
  LEGACY_USER_STORAGE_KEYS,
  USER_STORAGE_KEY,
  removeStorageEntries,
} from '../lib/storageKeys';
import { clientLogger } from './logger';

declare module 'axios' {
  interface AxiosRequestConfig {
    _retry?: boolean;
    skipAuthRefresh?: boolean;
    silentError?: boolean;
    _sessionRevision?: number;
    _sessionToken?: string | null;
  }

  interface InternalAxiosRequestConfig {
    _retry?: boolean;
    skipAuthRefresh?: boolean;
    silentError?: boolean;
    _sessionRevision?: number;
    _sessionToken?: string | null;
  }
}

type RequestConfig = InternalAxiosRequestConfig;

const logRequestError = (messageText: string, detail?: unknown) => {
  clientLogger.error(messageText, detail);
};

const request = axios.create({
  baseURL: '/api', // 使用代理转发
  timeout: 30000,
  withCredentials: true,
  headers: { 'X-SmartJXC-Session': '1' },
});

let pendingRefresh: { revision: number; token: string; promise: Promise<string | null> } | null = null;

const isCurrentRequest = (config: Pick<RequestConfig, '_sessionRevision'>): boolean => config._sessionRevision === getSessionRevision();
const sessionChanged = (config: RequestConfig) => new axios.CanceledError('登录会话已变化，请求已取消', {
  ...config, headers: AxiosHeaders.from(config.headers),
});

// 辅助函数：根据 HTTP 状态码获取默认错误信息
const getDefaultErrorMessage = (status: number): string => {
  const messages: Record<number, string> = {
    400: '请求参数错误',
    403: '无权限访问',
    404: '请求的资源不存在',
    500: '服务器内部错误',
    502: '网关错误',
    503: '服务暂不可用'
  };
  return messages[status] || `请求失败 (${status})`;
};

const clearAuthAndRedirect = (config: Pick<RequestConfig, '_sessionRevision' | '_sessionToken'>) => {
  if (!isCurrentRequest(config) || !config._sessionToken || config._sessionToken !== useUserStore.getState().token) return;
  useUserStore.getState().logout();
  removeStorageEntries(localStorage, USER_STORAGE_KEY, LEGACY_USER_STORAGE_KEYS);

  if (window.location.pathname !== '/login') {
    window.location.href = '/login';
    message.error('登录已过期，请重新登录');
  }
};

const getRefreshedToken = (revision: number, token: string): Promise<string | null> => {
  if (!pendingRefresh || pendingRefresh.revision !== revision || pendingRefresh.token !== token) {
    const refresh = { revision, token, promise: Promise.resolve<string | null>(null) };
    refresh.promise = (async () => {
      try {
        const response = await request.post('/auth/refresh', undefined, {
          silentError: true, skipAuthRefresh: true, _sessionRevision: revision,
        });
        if (revision !== getSessionRevision()) return null;
        // 同会话中已有更新的凭证时，不允许迟到刷新覆盖它。
        if (useUserStore.getState().token !== token) return useUserStore.getState().token;
        const refreshPayload = response as { data?: { token?: string; user?: unknown }; token?: string; user?: unknown } | null;
        const nextToken = refreshPayload?.data?.token || refreshPayload?.token || null;
        if (typeof nextToken === 'string' && nextToken) {
          const nextUser = parseAuthenticatedUser(refreshPayload?.data?.user ?? refreshPayload?.user);
          // Cookie 在同源标签页共享，另一标签登录后不能把其令牌写进旧账号上下文。
          if (nextUser.id !== useUserStore.getState().user?.id) {
            clearAuthAndRedirect({ _sessionRevision: revision, _sessionToken: token });
            return null;
          }
          useUserStore.getState().setToken(nextToken);
          useUserStore.getState().setUser(nextUser);
          return nextToken;
        }
        return null;
      } catch (error) {
        if (revision === getSessionRevision() && !axios.isCancel(error)) logRequestError('刷新令牌失败:', error);
        return null;
      } finally {
        // 旧账号完成时不能释放新账号正在使用的刷新锁。
        if (pendingRefresh === refresh) pendingRefresh = null;
      }
    })();
    pendingRefresh = refresh;
  }

  return pendingRefresh.promise;
};

export const refreshUserAccessToken = (): Promise<string | null> => {
  const token = useUserStore.getState().token;
  return token ? getRefreshedToken(getSessionRevision(), token) : Promise.resolve(null);
};

// 请求拦截器
request.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (config._sessionRevision === undefined) config._sessionRevision = getSessionRevision();
    if (!isCurrentRequest(config)) throw sessionChanged(config);
    const token = useUserStore.getState().token;
    config._sessionToken = token;
    config.headers = AxiosHeaders.from(config.headers);
    if (token) config.headers.set('Authorization', `Bearer ${token}`);
    // 管理端请求只使用当前 store 身份，退出后不能携带调用方残留的凭证。
    else config.headers.delete('Authorization');
    return config;
  },
  (error) => {
    throw error;
  },
  // 发起调用时即绑定身份，避免异步拦截器启动前切换账号。
  { synchronous: true },
);

// 响应拦截器
request.interceptors.response.use(
  (response) => {
    if (!isCurrentRequest(response.config)) throw sessionChanged(response.config);
    return response.data;
  },
  async (error: AxiosError) => {
    const originalRequest = (error.config || {}) as RequestConfig;
    if (axios.isCancel(error)) return Promise.reject(error);
    if (originalRequest._sessionRevision !== undefined && !isCurrentRequest(originalRequest)) {
      return Promise.reject(sessionChanged(originalRequest));
    }
    logRequestError('Request Error:', error);

    // 检查是否配置了静默错误（不显示全局错误提示）
    const silentError = originalRequest.silentError;

    if (error.response?.status === 401 && !originalRequest._retry && !originalRequest.skipAuthRefresh) {
      originalRequest._retry = true;
      const token = useUserStore.getState().token;
      // 多个请求使用旧 token 发出时，迟到的 401 可直接复用已刷新的 token。
      const nextToken = token && token !== originalRequest._sessionToken
        ? token
        : token ? await getRefreshedToken(getSessionRevision(), token) : null;
      if (!isCurrentRequest(originalRequest)) return Promise.reject(sessionChanged(originalRequest));
      if (nextToken) {
        return request(originalRequest);
      }
      clearAuthAndRedirect(originalRequest);
    } else if (error.response?.status === 401) {
      clearAuthAndRedirect(originalRequest);
    } else if (error.response) {
      // HTTP 错误响应（服务器返回了响应，但状态码不是 2xx）
      logRequestError('Error Response:', {
        status: error.response.status,
        data: error.response.data,
      });
      const { status, data } = error.response;
      const responseData = data as { message?: string } | undefined;
      const errorMessage = responseData?.message || getDefaultErrorMessage(status);

      // 覆盖 axios 默认英文错误消息为中文
      error.message = errorMessage;

      if (!silentError) {
        message.error(errorMessage);
      }
    } else if (error.request) {
      // 请求已发送但没有收到响应（网络错误、超时等）
      logRequestError('Error No Response:', error.message);

      if (!silentError) {
        if (error.code === 'ECONNABORTED') {
          message.error('请求超时，请检查网络连接');
        } else {
          message.error('网络连接失败，请检查网络');
        }
      }
    } else {
      // 请求配置错误
      logRequestError('Error Config:', error.message);

      if (!silentError) {
        message.error('请求配置错误');
      }
    }

    return Promise.reject(error);
  }
);

export default request;
