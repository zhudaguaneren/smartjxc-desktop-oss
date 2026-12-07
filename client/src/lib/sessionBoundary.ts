export interface SessionUser {
  id: number;
  role: string;
  permissions?: string[];
}

export interface SessionScope {
  readonly userId: number;
  readonly authority: string;
  readonly revision: number;
}

export interface SessionChange {
  previous: SessionScope | null;
  current: SessionScope | null;
  restore: boolean;
}

let revision = 0;
let currentScope: SessionScope | null = null;
const listeners = new Set<(change: SessionChange) => void>();

export const getUserAuthority = (user: SessionUser | null): string => user
  ? JSON.stringify([user.id, user.role, user.permissions ? [...new Set(user.permissions)].sort() : null])
  : '';

export function subscribeSessionChange(listener: (change: SessionChange) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function updateSession(
  user: SessionUser | null,
  { restart = false, restore = false }: { restart?: boolean; restore?: boolean } = {},
): number {
  const authority = getUserAuthority(user);
  if (!restart && authority === (currentScope?.authority || '')) return revision;
  const previous = currentScope;
  revision += 1;
  currentScope = user ? Object.freeze({ userId: user.id, authority, revision }) : null;
  for (const listener of listeners) {
    try {
      listener({ previous, current: currentScope, restore });
    } catch {
      // 缓存等订阅者失败不能阻止退出或恢复会话，也不能影响其他订阅者。
    }
  }
  return revision;
}

export const getSessionScope = (): SessionScope | null => currentScope;
// 更新凭证本身不创建新会话；账号、权限变化或显式重新登录才递增。
export const getSessionRevision = (): number => revision;
export const isSessionCurrent = (scope: SessionScope | null): scope is SessionScope =>
  scope !== null && scope.revision === currentScope?.revision
  && scope.userId === currentScope.userId && scope.authority === currentScope.authority;
