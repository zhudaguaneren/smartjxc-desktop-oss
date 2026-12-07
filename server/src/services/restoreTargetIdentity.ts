import bcrypt from 'bcryptjs';
import type { JwtPayload } from '../middleware/auth';
import {
  isBcryptHash,
  validateUserBackupRecords,
  type BackupDataScope,
} from './backupRestoreConfig';

type RestoreTargetIdentityInput = {
  dataScope: BackupDataScope;
  mode: 'full' | 'merge';
  currentUsers: unknown;
  actor: Readonly<Pick<JwtPayload, 'userId' | 'username' | 'role' | 'authEpoch'>> | undefined;
  password: unknown;
  verifiedExpiresAt: number | null;
};

type IdentityResult = { ok: true } | { ok: false; status: 401 | 403 | 409; message: string };

const staleSession = (): IdentityResult => ({
  ok: false,
  status: 401,
  message: '当前登录状态已失效，请重新登录',
});
export const sessionIsCurrent = (expiresAt: number | null): boolean =>
  typeof expiresAt === 'number' && Number.isFinite(expiresAt) && Date.now() < expiresAt;

/** 仅接收同一恢复事务持锁读出的完整用户快照，可信JWT截止由认证层提供。 */
export async function validateRestoreTargetIdentity(
  input: RestoreTargetIdentityInput,
): Promise<IdentityResult> {
  if (
    !sessionIsCurrent(input.verifiedExpiresAt) ||
    !input.actor ||
    !Array.isArray(input.currentUsers)
  ) {
    return staleSession();
  }
  const actor = input.actor;
  const matches = input.currentUsers.filter(
    (row: unknown) =>
      row !== null &&
      typeof row === 'object' &&
      !Array.isArray(row) &&
      (row as Record<string, unknown>).id === actor.userId,
  ) as Record<string, unknown>[];
  const current = matches[0];
  if (
    !Number.isSafeInteger(actor.userId) ||
    actor.userId <= 0 ||
    matches.length !== 1 ||
    current.username !== actor.username ||
    actor.role !== 'admin' ||
    current.role !== 'admin' ||
    current.status !== 1 ||
    typeof actor.authEpoch !== 'string' ||
    actor.authEpoch === '' ||
    current.authEpoch !== actor.authEpoch
  )
    return staleSession();

  const invalidPassword: IdentityResult = { ok: false, status: 403, message: '密码验证失败' };
  if (
    typeof input.password !== 'string' ||
    input.password.length === 0 ||
    Buffer.byteLength(input.password, 'utf8') > 72 ||
    !isBcryptHash(current.password)
  )
    return invalidPassword;
  let passwordMatches = false;
  try {
    passwordMatches = await bcrypt.compare(input.password, current.password);
  } catch {
    passwordMatches = false;
  }
  // bcrypt等待期间也可能跨过JWT截止点，不能把入场时有效视作永久有效。
  if (!sessionIsCurrent(input.verifiedExpiresAt)) return staleSession();
  if (!passwordMatches) return invalidPassword;

  // 仅完整覆盖可替换旧身份；基础覆盖仍保留业务，必须保护原用户引用。
  if (
    !(input.dataScope === 'full' && input.mode === 'full') &&
    !validateUserBackupRecords(input.currentUsers).ok
  ) {
    return { ok: false, status: 409, message: '本机管理员状态异常，已拒绝恢复' };
  }
  return { ok: true };
}
