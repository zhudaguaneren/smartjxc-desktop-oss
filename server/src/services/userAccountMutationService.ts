import type { Transaction } from 'sequelize';
import sequelize from '../config/database';
import User from '../models/User';
import type { JwtPayload } from '../middleware/auth';
import { ApiError } from '../utils/errors';
import { logActionStrict } from '../utils/logger';
import { parseStoredPermissions } from './storedPermissions';

const { resolvePermissionSet } =
  require('../../../shared/constants/permissions.js') as typeof import('../../../shared/constants/permissions.types');

const auditSnapshot = (user: User) => ({
  id: user.id,
  username: user.username,
  realName: user.realName,
  role: user.role,
  status: user.status,
  permissions: resolvePermissionSet(user.role, parseStoredPermissions(user.permissions, user.id)),
});

// 账号写入和审计共用事务；审计失败时不能提交账号变更或提前返回成功。
export const runAuditedUserMutation = async <T>(
  actor: JwtPayload,
  targetId: string | number,
  action: string,
  mutate: (
    user: User,
    transaction: Transaction,
  ) => Promise<{ result: T; credentialsChanged?: boolean; deleted?: boolean }>,
  ip?: string,
): Promise<T> =>
  sequelize.transaction({ logging: false }, async (transaction) => {
    const user = await User.findByPk(targetId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      logging: false,
    });
    if (!user) throw new ApiError(404, '用户不存在');
    const before = auditSnapshot(user);
    const mutation = await mutate(user, transaction);
    await logActionStrict(
      transaction,
      actor.userId,
      actor.username,
      '系统认证',
      action,
      JSON.stringify({
        before,
        after: mutation.deleted ? null : auditSnapshot(user),
        ...(mutation.credentialsChanged ? { credentialsChanged: true } : {}),
      }),
      ip,
      String(user.id),
    );
    return mutation.result;
  });
