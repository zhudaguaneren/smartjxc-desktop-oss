import User from '../models/User';
import { isBcryptHash } from './backupRestoreConfig';

export type OrdinaryStandaloneLoginIdentity =
  | { state: 'ready'; user: User }
  | { state: 'disabled' | 'unavailable' };

/** 仅普通登录：读取完整有序User范围，不接管、修复或筛掉第二身份。 */
export async function readOrdinaryStandaloneLoginIdentity(): Promise<OrdinaryStandaloneLoginIdentity> {
  // 最多两行足以证明不唯一；where会隐藏第二用户，不能按admin/id先筛选。
  const users = await User.findAll({
    attributes: [
      'id',
      'username',
      'realName',
      'role',
      'status',
      'permissions',
      'password',
      'authEpoch',
    ],
    order: [['id', 'ASC']],
    limit: 2,
    logging: false,
  });
  if (!Array.isArray(users) || users.length !== 1) return { state: 'unavailable' };
  const user = users[0];
  if (!user || user.id !== 1 || user.username !== 'admin' || user.role !== 'admin')
    return { state: 'unavailable' };
  // 保留旧禁用拒绝优先于密码验证的顺序；disabled从不成为可签发会话的ready。
  if (user.status === 0) return { state: 'disabled' };
  if (
    user.status !== 1 ||
    typeof user.authEpoch !== 'string' ||
    user.authEpoch === '' ||
    !isBcryptHash(user.password)
  )
    return { state: 'unavailable' };
  return { state: 'ready', user };
}
