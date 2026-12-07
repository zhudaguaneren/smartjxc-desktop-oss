import { randomUUID } from 'node:crypto';
import sequelize from '../config/database';
import User from '../models/User';
import ApiAccessKey from '../models/ApiAccessKey';

// 网页退出只终止网页会话；在同一事务内迁移仍有效的智能体凭证，不能复活已失效凭证。
export const logoutUserSession = async (userId: number, expectedEpoch: string): Promise<void> => {
  await sequelize.transaction({ logging: false }, async (transaction) => {
    const user = await User.findByPk(userId, {
      attributes: ['id', 'authEpoch'],
      transaction,
      lock: transaction.LOCK.UPDATE,
      logging: false,
    });
    if (!user || user.authEpoch !== expectedEpoch) return;
    const nextEpoch = randomUUID();
    await user.update({ authEpoch: nextEpoch }, { transaction, logging: false });
    await ApiAccessKey.update(
      { authEpoch: nextEpoch },
      {
        where: { userId, authEpoch: expectedEpoch },
        transaction,
        logging: false,
      },
    );
  });
};
