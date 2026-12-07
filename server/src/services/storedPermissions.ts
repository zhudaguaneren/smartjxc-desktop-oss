import { logger } from '../utils/logger';

// 只有数据库空值表示角色默认权限；损坏配置必须拒绝授权，不能恢复默认权限。
export const parseStoredPermissions = (
  rawPermissions?: string | null,
  userId?: number,
): string[] | null => {
  if (rawPermissions === null || rawPermissions === undefined) return null;

  try {
    const parsed: unknown = JSON.parse(rawPermissions);
    if (Array.isArray(parsed) && parsed.every((permission) => typeof permission === 'string')) {
      return parsed;
    }
  } catch {
    // JSON 解析异常可能包含原始内容，不记录异常或权限字段值。
  }
  logger.warn('user_permissions_invalid', { userId });
  return [];
};
