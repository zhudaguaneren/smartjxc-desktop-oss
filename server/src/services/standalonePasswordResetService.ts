import { Transaction } from 'sequelize';
import sequelize from '../config/database';
import User from '../models/User';
import { logActionStrict } from '../utils/logger';
import { ApiError } from '../utils/errors';

export async function resetStandaloneAdminPassword(
  newPassword: string,
  confirmPassword: string,
  ip?: string,
): Promise<void> {
  if (
    typeof newPassword !== 'string' ||
    typeof confirmPassword !== 'string' ||
    [...newPassword].length < 8 ||
    Buffer.byteLength(newPassword, 'utf8') > 72
  ) {
    throw new ApiError(400, '新密码至少8个字符且不能超过72个UTF-8字节', 'INVALID_LOCAL_PASSWORD');
  }
  if (newPassword !== confirmPassword) {
    throw new ApiError(400, '两次密码不一致', 'LOCAL_PASSWORD_MISMATCH');
  }
  await sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE, logging: false },
    async (transaction) => {
      // 不按username筛选：锁住有序用户范围，第二用户存在即拒绝；不默默删除或修复。
      const users = await User.findAll({
        attributes: ['id', 'username', 'role', 'status', 'authEpoch'],
        order: [['id', 'ASC']],
        limit: 2,
        transaction,
        lock: transaction.LOCK.UPDATE,
        logging: false,
      });
      const user = users[0];
      if (
        users.length !== 1 ||
        user.id !== 1 ||
        user.username !== 'admin' ||
        user.role !== 'admin' ||
        user.status !== 1
      ) {
        throw new ApiError(
          409,
          '本机管理员状态异常，请先恢复唯一管理员',
          'LOCAL_ADMIN_STATE_INVALID',
        );
      }
      // 复用User真实beforeUpdate钩子的bcrypt哈希及authEpoch轮换，不签发新会话。
      user.password = newPassword;
      await user.save({ transaction, logging: false });
      await logActionStrict(
        transaction,
        user.id,
        user.username,
        '系统认证',
        '本机重置密码',
        JSON.stringify({ credentialsChanged: true, recovery: 'local-instance' }),
        ip,
        String(user.id),
      );
    },
  );
}
