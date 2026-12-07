import jwt from 'jsonwebtoken';
import User from '../models/User';
import type { JwtPayload } from '../middleware/auth';
import { parseLoginRequestPayload } from '../../../shared/contracts/auth.runtime.js';
import { createUserAccessToken, type UserAccessTokenPayload } from './authTokenService';
import { isBcryptHash } from './backupRestoreConfig';
import { ApiError } from '../utils/errors';

export const STANDALONE_RESTORE_SESSION_PURPOSE = 'local-full-restore' as const;
const tokenIssuer = 'smartjxc';
const tokenAudience = 'smartjxc-local-full-restore';
const tokenLifetimeSeconds = 15 * 60;

class InvalidRestoreSession extends ApiError {
  constructor() {
    super(401, '本机完整恢复凭据无效', 'LOCAL_FULL_RESTORE_SESSION_INVALID');
  }
}
const invalidSession = () => new InvalidRestoreSession();
const authenticationFailed = () =>
  new ApiError(500, '本机完整恢复认证失败', 'LOCAL_FULL_RESTORE_AUTH_FAILED', true, false);

function assertCurrentAdmin(user: User | null): asserts user is User {
  if (
    !user ||
    !Number.isSafeInteger(user.id) ||
    user.id <= 0 ||
    typeof user.username !== 'string' ||
    user.username.trim() === '' ||
    user.role !== 'admin' ||
    user.status !== 1 ||
    typeof user.authEpoch !== 'string' ||
    user.authEpoch === '' ||
    !isBcryptHash(user.password)
  )
    throw invalidSession();
}

/**
 * 仅认证已有有效旧admin：不检查/修复整个User集合，不签普通JWT或refresh cookie。
 * 后继HTTP须先经过本轮published startupInstance boundary，再调用本服务；本包尚未挂路由。
 * password保留原字节及恢复既有1..72UTF8字节界限，不套首次设密强度；未知结果不自动重试。
 */
export async function createStandaloneRestoreSession(
  username: unknown,
  password: unknown,
): Promise<string> {
  try {
    if (arguments.length !== 2) throw invalidSession();
    let input: ReturnType<typeof parseLoginRequestPayload>;
    try {
      input = parseLoginRequestPayload({ username, password });
    } catch {
      throw invalidSession();
    }
    if (Buffer.byteLength(input.password, 'utf8') > 72) throw invalidSession();
    const user = await User.findOne({
      where: { username: input.username },
      attributes: ['id', 'username', 'role', 'status', 'password', 'authEpoch'],
      logging: false,
    });
    assertCurrentAdmin(user);
    if ((await user.validatePassword(input.password)) !== true) throw invalidSession();
    // 走既有正式签名器的15m默认策略；用途字段使强制普通auth立即拒绝该token。
    const payload: UserAccessTokenPayload & {
      actorType: typeof STANDALONE_RESTORE_SESSION_PURPOSE;
    } = {
      userId: user.id,
      username: user.username,
      role: 'admin',
      authEpoch: user.authEpoch,
      actorType: STANDALONE_RESTORE_SESSION_PURPOSE,
    };
    return createUserAccessToken(payload, { issuer: tokenIssuer, audience: tokenAudience });
  } catch (error) {
    if (error instanceof InvalidRestoreSession) throw error;
    // 不带原driver/bcrypt/sign错误及cause，避免通用日志或开发响应泄漏凭据。
    throw authenticationFailed();
  }
}

export type VerifiedStandaloneRestoreSession = Readonly<{
  user: JwtPayload;
  expiresAt: number;
}>;

/** 只能从实际JWT验签和当前User生成身份/截止，不能由请求属性或调用方参数注入。 */
export async function authenticateStandaloneRestoreSession(
  token: unknown,
): Promise<VerifiedStandaloneRestoreSession> {
  try {
    if (arguments.length !== 1 || typeof token !== 'string' || token.length > 8192)
      throw invalidSession();
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET不可用');
    const verificationStartedAt = Math.floor(Date.now() / 1000);
    let decoded: string | jwt.JwtPayload;
    try {
      decoded = jwt.verify(token, secret, {
        algorithms: ['HS256'],
        issuer: tokenIssuer,
        audience: tokenAudience,
        maxAge: '15m',
      });
    } catch {
      throw invalidSession();
    }
    if (
      typeof decoded === 'string' ||
      decoded.actorType !== STANDALONE_RESTORE_SESSION_PURPOSE ||
      decoded.iss !== tokenIssuer ||
      decoded.aud !== tokenAudience ||
      typeof decoded.userId !== 'number' ||
      !Number.isSafeInteger(decoded.userId) ||
      decoded.userId <= 0 ||
      typeof decoded.username !== 'string' ||
      decoded.username === '' ||
      decoded.role !== 'admin' ||
      typeof decoded.authEpoch !== 'string' ||
      decoded.authEpoch === '' ||
      typeof decoded.iat !== 'number' ||
      !Number.isSafeInteger(decoded.iat) ||
      decoded.iat <= 0 ||
      decoded.iat > verificationStartedAt ||
      typeof decoded.exp !== 'number' ||
      !Number.isSafeInteger(decoded.exp) ||
      decoded.exp <= decoded.iat ||
      decoded.exp - decoded.iat > tokenLifetimeSeconds
    )
      throw invalidSession();
    const expiresAt = Math.min(decoded.exp, decoded.iat + tokenLifetimeSeconds) * 1000;
    const user = await User.findByPk(decoded.userId, {
      attributes: ['id', 'username', 'role', 'status', 'password', 'authEpoch'],
      logging: false,
    });
    assertCurrentAdmin(user);
    if (
      user.id !== decoded.userId ||
      user.username !== decoded.username ||
      user.authEpoch !== decoded.authEpoch ||
      Date.now() >= expiresAt
    )
      throw invalidSession();
    return Object.freeze<VerifiedStandaloneRestoreSession>({
      user: {
        userId: user.id,
        username: user.username,
        role: 'admin',
        authEpoch: user.authEpoch,
      },
      expiresAt,
    });
  } catch (error) {
    if (error instanceof InvalidRestoreSession) throw error;
    throw authenticationFailed();
  }
}
