import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { verifyUserAccessToken } from '../services/authTokenService';
import { readOrdinaryStandaloneAccessIdentity } from '../services/ordinaryStandaloneSessionIdentity';
import { resolveStoredUserPermissions } from '../services/userPermissionProjection';
import type { UserRole } from '../../../shared/constants/permissions.types';

type PermissionRuntime = typeof import('../../../shared/constants/permissions.types');
const { hasPermission: hasSharedPermission } =
  require('../../../shared/constants/permissions.js') as PermissionRuntime;
import type User from '../models/User';
import {
  authenticateStandaloneRestoreSession,
  STANDALONE_RESTORE_SESSION_PURPOSE,
} from '../services/standaloneRestoreSessionService';
import { ApiError } from '../utils/errors';

export type { UserRole } from '../../../shared/constants/permissions.types';

// JWT 负载接口
export interface JwtPayload {
  userId: number;
  username: string;
  role: UserRole;
  permissions?: string[]; // Add permissions to payload
  authEpoch: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: JwtPayload;
  }
}

const authenticatedRequestContexts = new WeakMap<
  Request,
  Readonly<{
    user: JwtPayload;
    actor: Readonly<Pick<JwtPayload, 'userId' | 'username' | 'role' | 'authEpoch'>>;
    expiresAt: number;
    purpose: 'user' | typeof STANDALONE_RESTORE_SESSION_PURPOSE;
  }>
>();

// 仅认证成功的本轮请求可读取；请求字段或复制的用户对象不能构造可信上下文。
export const getAuthenticatedRequestExpiresAt = (req: Request): number | null => {
  const context = authenticatedRequestContexts.get(req);
  const user = req.user;
  if (
    !context ||
    !user ||
    context.user !== user ||
    context.actor.userId !== user.userId ||
    context.actor.username !== user.username ||
    context.actor.role !== user.role ||
    context.actor.authEpoch !== user.authEpoch
  ) {
    return null;
  }
  return context.expiresAt;
};

/** 只读用途；仍须同一request/user引用及身份快照，不能以req属性冒充。 */
export const getAuthenticatedRequestPurpose = (
  req: Request,
): 'user' | typeof STANDALONE_RESTORE_SESSION_PURPOSE | null => {
  if (getAuthenticatedRequestExpiresAt(req) === null) return null;
  return authenticatedRequestContexts.get(req)?.purpose ?? null;
};

const readBearerToken = (req: Request): string | null => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  return authHeader.split(' ')[1];
};

/**
 * JWT 认证中间件
 * 验证请求头中的 Bearer Token
 */
class UserAuthenticationError extends Error {}

function authenticateCurrentUser(
  user: User,
  authEpoch: unknown,
  expiresAt: number | null,
): { user: JwtPayload; expiresAt: number | null } {
  if (user.status !== 1) throw new UserAuthenticationError('账号已被禁用，请联系管理员');
  if (typeof authEpoch !== 'string' || authEpoch !== user.authEpoch) {
    throw new UserAuthenticationError('登录凭证已失效，请重新登录');
  }
  return {
    user: {
      userId: user.id,
      username: user.username,
      role: user.role as UserRole,
      permissions: resolveStoredUserPermissions(user),
      authEpoch: user.authEpoch,
    },
    expiresAt,
  };
}

async function authenticateStandaloneUserToken(token: string) {
  const { userId, authEpoch, expiresAt } = verifyUserAccessToken(token);
  const identity = await readOrdinaryStandaloneAccessIdentity();
  if (identity.kind === 'invalid') {
    throw new UserAuthenticationError('登录凭证已失效，请重新登录');
  }
  if (identity.kind === 'missing' || identity.user.id !== userId) {
    throw new UserAuthenticationError('用户不存在或已被删除');
  }
  return authenticateCurrentUser(identity.user, authEpoch, expiresAt);
}

async function authenticateUserRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  authenticatedRequestContexts.delete(req);
  delete req.user;
  try {
    const token = readBearerToken(req);
    if (!token) {
      res.status(401).json({ success: false, message: '未授权访问，请先登录' });
      return;
    }

    const authenticated = await authenticateStandaloneUserToken(token);
    req.user = authenticated.user;
    if (authenticated.expiresAt !== null) {
      authenticatedRequestContexts.set(
        req,
        Object.freeze({
          user: authenticated.user,
          actor: Object.freeze({
            userId: authenticated.user.userId,
            username: authenticated.user.username,
            role: authenticated.user.role,
            authEpoch: authenticated.user.authEpoch,
          }),
          expiresAt: authenticated.expiresAt,
          purpose: 'user',
        }),
      );
    }

    next();
  } catch (error) {
    if (error instanceof UserAuthenticationError) {
      res.status(401).json({ success: false, message: error.message });
    } else if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({ success: false, message: '登录已过期，请重新登录' });
    } else if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ success: false, message: '无效的登录凭证' });
    } else {
      next(error);
    }
  }
}

export const authMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => authenticateUserRequest(req, res, next);

export const standaloneUserAuthMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => authenticateUserRequest(req, res, next);

/** 从实际用途 JWT 和当前旧管理员绑定同一请求，供已通过实例边界的恢复工作调用。 */
export async function authenticateStandaloneRestoreRequest(req: Request): Promise<void> {
  authenticatedRequestContexts.delete(req);
  delete req.user;
  const token = readBearerToken(req);
  if (!token) {
    throw new ApiError(401, '本机完整恢复凭据无效', 'LOCAL_FULL_RESTORE_SESSION_INVALID');
  }
  const authenticated = await authenticateStandaloneRestoreSession(token);
  req.user = authenticated.user;
  authenticatedRequestContexts.set(
    req,
    Object.freeze({
      user: authenticated.user,
      actor: Object.freeze({
        userId: authenticated.user.userId,
        username: authenticated.user.username,
        role: authenticated.user.role,
        authEpoch: authenticated.user.authEpoch,
      }),
      expiresAt: authenticated.expiresAt,
      purpose: STANDALONE_RESTORE_SESSION_PURPOSE,
    }),
  );
}

export const standaloneRestoreAuthMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await authenticateStandaloneRestoreRequest(req);
    next();
  } catch (error) {
    if (error instanceof ApiError && error.statusCode < 500) {
      res
        .status(error.statusCode)
        .json({ success: false, message: error.message, code: error.code });
      return;
    }
    next(
      error instanceof ApiError
        ? error
        : new ApiError(500, '本机完整恢复认证失败', 'LOCAL_FULL_RESTORE_AUTH_FAILED', true, false),
    );
  }
};

/**
 * 角色检查中间件工厂
 * @param allowedRoles 允许访问的角色数组
 * @returns 中间件函数
 */
export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user?.role || !allowedRoles.includes(req.user.role)) {
      const rolesText = allowedRoles
        .map((r) => {
          switch (r) {
            case 'admin':
              return '管理员';
            case 'manager':
              return '经理';
            case 'staff':
              return '员工';
          }
        })
        .join('、');

      res.status(403).json({
        success: false,
        message: `权限不足，需要以下角色之一: ${rolesText}`,
      });
      return;
    }
    next();
  };
};

/**
 * 权限检查中间件工厂
 * @param permission 需要的权限标识
 * @returns 中间件函数
 */
export const requirePermission = (permission: string) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user?.role) {
      res.status(403).json({ success: false, message: '未获取到用户角色信息' });
      return;
    }

    if (hasSharedPermission(req.user.role, permission, req.user.permissions)) {
      next();
      return;
    }

    res.status(403).json({ success: false, message: '您没有执行此操作的权限' });
  };
};

/**
 * 检查用户是否有特定权限
 * @param role 用户角色
 * @param permission 权限标识
 * @returns 是否有权限
 */
export const hasPermission = (
  role: UserRole,
  permission: string,
  userPermissions?: string[],
): boolean => {
  return hasSharedPermission(role, permission, userPermissions);
};
