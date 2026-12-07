import jwt, { type SignOptions } from 'jsonwebtoken';
import type { UserRole } from '../../../shared/constants/permissions.types';

const USER_TOKEN_EXPIRES_IN: SignOptions['expiresIn'] = '15m';

const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
};

export type UserAccessTokenPayload = {
  userId: number;
  username: string;
  role: UserRole;
  permissions?: string[];
  authEpoch: string;
};

export const createUserAccessToken = (
  payload: UserAccessTokenPayload,
  options: SignOptions = {},
): string =>
  jwt.sign(payload, getJwtSecret(), {
    expiresIn: USER_TOKEN_EXPIRES_IN,
    ...options,
  });

/** 只验证普通访问令牌，账号存在、权限及代次仍由调用方核对。 */
export const verifyUserAccessToken = (
  token: string,
): Readonly<{ userId: number; authEpoch: unknown; expiresAt: number | null }> => {
  const secret = getJwtSecret();
  // jsonwebtoken 对 iat=0 使用验证时刻；提前取秒数，不能因后续账号读取推迟截止。
  const verificationStartedAt = Math.floor(Date.now() / 1000);
  const decoded = jwt.verify(token, secret, { maxAge: '15m' });
  if (
    typeof decoded === 'string' ||
    decoded.actorType !== undefined ||
    !Number.isSafeInteger(decoded.userId) ||
    decoded.userId <= 0
  ) {
    throw new jwt.JsonWebTokenError('无效的管理端登录凭证');
  }
  const maxAgeExpiresAt =
    typeof decoded.iat === 'number'
      ? Math.floor((decoded.iat || verificationStartedAt) + 15 * 60) * 1000
      : NaN;
  const expiresAt = Math.min(
    typeof decoded.exp === 'number' ? decoded.exp * 1000 : Infinity,
    maxAgeExpiresAt,
  );
  return {
    userId: decoded.userId as number,
    authEpoch: decoded.authEpoch,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
  };
};
