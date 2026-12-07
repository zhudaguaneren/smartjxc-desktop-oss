import User from '../models/User';

type SessionIdentityRead =
  | { kind: 'missing' }
  | { kind: 'invalid' }
  | { kind: 'disabled' | 'ready'; user: User };

async function inspectOrdinaryStandaloneSessionIdentity(
  view: 'access' | 'session' | 'profile',
): Promise<SessionIdentityRead> {
  const users = await User.findAll({
    attributes: [
      'id',
      'username',
      ...(view === 'access' ? [] : ['realName']),
      'role',
      'status',
      ...(view === 'profile' ? ['createdAt'] : []),
      'permissions',
      'authEpoch',
    ],
    order: [['id', 'ASC']],
    limit: 2,
    logging: false,
  });
  if (!Array.isArray(users) || users.length > 1) return { kind: 'invalid' };
  if (users.length === 0) return { kind: 'missing' };

  const [user] = users;
  if (!user || user.id !== 1 || user.username !== 'admin' || user.role !== 'admin') {
    return { kind: 'invalid' };
  }
  if (user.status !== 1) return { kind: 'disabled', user };
  if (typeof user.authEpoch !== 'string' || user.authEpoch === '') return { kind: 'invalid' };
  return { kind: 'ready', user };
}

/** 普通刷新读取完整用户范围，只接受唯一的可用固定管理员。 */
export async function readOrdinaryStandaloneSessionIdentity(): Promise<User | null> {
  const identity = await inspectOrdinaryStandaloneSessionIdentity('session');
  return identity.kind === 'ready' ? identity.user : null;
}

/** 当前用户资料保留空表、停用和身份无效的不同响应。 */
export function readOrdinaryStandaloneProfileIdentity(): Promise<SessionIdentityRead> {
  return inspectOrdinaryStandaloneSessionIdentity('profile');
}

/** 普通 JWT 鉴权只读取固定身份、权限与会话代次。 */
export function readOrdinaryStandaloneAccessIdentity(): Promise<SessionIdentityRead> {
  return inspectOrdinaryStandaloneSessionIdentity('access');
}
