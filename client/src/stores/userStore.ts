import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { updateSession } from '../lib/sessionBoundary';
import type { AuthenticatedUser } from '@shared/contracts/auth.ts';
import {
  ROLE_HIERARCHY,
  ROLE_LABELS,
  hasPermission as hasRolePermission,
  type UserRole,
} from '@shared/constants/permissions.ts';
import {
  LEGACY_USER_STORAGE_KEYS,
  USER_STORAGE_KEY,
  migrateLegacyStorageKeys,
} from '../lib/storageKeys';

export type { UserRole } from '@shared/constants/permissions.ts';

export type User = AuthenticatedUser;

migrateLegacyStorageKeys(USER_STORAGE_KEY, LEGACY_USER_STORAGE_KEYS);

// 用户状态接口
interface UserState {
  aiSessionRevision: number;
  token: string | null;
  user: User | null;
  setToken: (token: string) => void;
  setUser: (user: User) => void;
  login: (token: string, user: User) => void;
  restoreSession: (token: string, user: User) => void;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
  hasRole: (role: UserRole | UserRole[]) => boolean;
  isAdmin: () => boolean;
  isManager: () => boolean;
}

export const useUserStore = create<UserState>()(
  persist(
    (set, get) => ({
      aiSessionRevision: 0,
      token: null,
      user: null,
      
      // 设置 token
      setToken: (token) => set({ token }),
      
      // 设置用户信息
      setUser: (user) => set({ user, aiSessionRevision: updateSession(user) }),
      
      // 登录（同时设置 token 和用户）
      login: (token, user) => set({ token, user, aiSessionRevision: updateSession(user, { restart: true }) }),
      
      restoreSession: (token, user) => set({ token, user, aiSessionRevision: updateSession(user, { restore: true }) }),

      // 退出登录
      logout: () => set({ token: null, user: null, aiSessionRevision: updateSession(null, { restart: true }) }),
      
      // 检查是否有特定权限
      hasPermission: (permission) => {
        const { user } = get();
        if (!user) return false;
        return hasRolePermission(user.role, permission, user.permissions);
      },
      
      // 检查是否为指定角色
      hasRole: (role) => {
        const { user } = get();
        if (!user) return false;
        if (Array.isArray(role)) {
          return role.includes(user.role);
        }
        return user.role === role;
      },
      
      // 是否为管理员
      isAdmin: () => {
        const { user } = get();
        return user?.role === 'admin';
      },
      
      // 是否为经理或以上
      isManager: () => {
        const { user } = get();
        if (!user) return false;
        return ROLE_HIERARCHY[user.role] >= ROLE_HIERARCHY.manager;
      },
    }),
    {
      name: USER_STORAGE_KEY,
      version: 1,
      // 丢弃旧版本落盘的 JWT；只有 HttpOnly 刷新 Cookie 可以恢复登录。
      migrate: (state) => ({ user: (state as { user?: User } | null)?.user ?? null }),
      merge: (persisted, current) => ({ ...current, user: (persisted as { user?: User } | null)?.user ?? null, token: current.token }),
      onRehydrateStorage: () => (state) => {
        updateSession(state?.token && state.user ? state.user : null, { restore: true });
      },
      partialize: (state) => ({
        user: state.user,
      }),
    }
  )
);

// 权限检查 Hook
export const usePermission = (permission: string) => {
  return useUserStore((state) => state.hasPermission(permission));
};

// 角色检查 Hook
export const useRole = (role: UserRole | UserRole[]) => {
  return useUserStore((state) => state.hasRole(role));
};

// 获取角色显示名称
export const getRoleLabel = (role: UserRole): string => {
  return ROLE_LABELS[role] || role;
};
