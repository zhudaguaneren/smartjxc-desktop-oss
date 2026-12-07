import type { UserRole } from '../../../shared/constants/permissions.types';
import { parseStoredPermissions } from './storedPermissions';

type PermissionRuntime = typeof import('../../../shared/constants/permissions.types');
const { resolvePermissionSet } =
  require('../../../shared/constants/permissions.js') as PermissionRuntime;

export type StoredUserPermissionSource = Readonly<{
  id: number;
  role: UserRole;
  permissions?: string | null;
}>;

// 只投影当前持久账号的权限；不校验身份、不读取JWT声明、不修复或写入账号。
export const resolveStoredUserPermissions = (user: StoredUserPermissionSource): string[] =>
  resolvePermissionSet(user.role, parseStoredPermissions(user.permissions, user.id));
