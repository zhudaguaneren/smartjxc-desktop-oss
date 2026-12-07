import { Transaction, UniqueConstraintError } from 'sequelize';
import sequelize from '../config/database';
import User from '../models/User';
import { logActionStrict } from '../utils/logger';
import { ApiError } from '../utils/errors';

const stateFromUsers = (users: User[]): 'setup-required' | 'ready' => {
  if (users.length === 0) return 'setup-required';
  const user = users[0];
  if (
    users.length === 1 &&
    user.id === 1 &&
    user.username === 'admin' &&
    user.role === 'admin' &&
    user.status === 1
  )
    return 'ready';
  throw new ApiError(409, '本机管理员状态异常，请先恢复唯一管理员', 'LOCAL_ADMIN_STATE_INVALID');
};

export async function getStandaloneAdminSetupState(): Promise<'setup-required' | 'ready'> {
  const users = await User.findAll({
    attributes: ['id', 'username', 'role', 'status'],
    order: [['id', 'ASC']],
    limit: 2,
    logging: false,
  });
  return stateFromUsers(users);
}

export async function setupStandaloneAdmin(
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
  if (newPassword !== confirmPassword)
    throw new ApiError(400, '两次密码不一致', 'LOCAL_PASSWORD_MISMATCH');
  // 不自动重试事务；提交结果未知时由调用方重新查询状态，不能再次设密或覆盖。
  await sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE, logging: false },
    async (transaction) => {
      const users = await User.findAll({
        attributes: ['id', 'username', 'role', 'status'],
        order: [['id', 'ASC']],
        limit: 2,
        transaction,
        lock: transaction.LOCK.UPDATE,
        logging: false,
      });
      if (stateFromUsers(users) === 'ready')
        throw new ApiError(409, '管理员已完成首次设密，请登录', 'LOCAL_ADMIN_ALREADY_INITIALIZED');
      let user: User;
      try {
        // 主键与username唯一约束拒绝竞争创建；不采用findOrCreate以免接管已有账户。
        user = await User.create(
          {
            id: 1,
            username: 'admin',
            password: newPassword,
            realName: '系统管理员',
            role: 'admin',
            status: 1,
            permissions: null,
          },
          { transaction, logging: false },
        );
      } catch (error) {
        if (error instanceof UniqueConstraintError)
          throw new ApiError(
            409,
            '管理员初始化发生冲突，请重新查询状态',
            'LOCAL_ADMIN_SETUP_CONFLICT',
          );
        throw error;
      }
      await logActionStrict(
        transaction,
        user.id,
        user.username,
        '系统认证',
        '首次设置管理员密码',
        JSON.stringify({ credentialsChanged: true, initialization: 'local-instance' }),
        ip,
        String(user.id),
      );
    },
  );
}
