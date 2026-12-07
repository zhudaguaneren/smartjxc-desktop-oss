import { Router, Request, Response, NextFunction } from 'express';
import { logoutUserSession } from '../services/authSessionLogoutService';
import { body } from 'express-validator';
import { validateRequest } from '../middleware/validate';
import type { User } from '../models';
import { requirePermission, standaloneUserAuthMiddleware } from '../middleware/auth';
import { logAction, logger } from '../utils/logger';
import {
  parseAuthenticatedUser,
  parseChangePasswordPayload,
  parseChangePasswordSuccessResponse,
  parseCurrentUserSuccessResponse,
  parseStandaloneLoginRequestPayload,
  parseLoginSuccessResponse,
  parseLogoutSuccessResponse,
  parseRefreshTokenSuccessResponse,
} from '../../../shared/contracts/auth.runtime.js';
import type { UserRole } from '../../../shared/constants/permissions.types';
import { createUserAccessToken } from '../services/authTokenService';
import { readOrdinaryStandaloneLoginIdentity } from '../services/ordinaryStandaloneLoginIdentity';
import {
  readOrdinaryStandaloneProfileIdentity,
  readOrdinaryStandaloneSessionIdentity,
} from '../services/ordinaryStandaloneSessionIdentity';
import { resolveStoredUserPermissions } from '../services/userPermissionProjection';
import { runAuditedUserMutation } from '../services/userAccountMutationService';
import { ApiError } from '../utils/errors';
import {
  clearBrowserRefreshCookie,
  readBrowserRefresh,
  requireBrowserSessionRequest,
  setBrowserRefreshCookie,
} from '../services/browserSessionService';

const router = Router();

const buildAuthenticatedUser = (
  user: Pick<User, 'id' | 'username' | 'realName' | 'role'>,
  permissions: string[],
) =>
  parseAuthenticatedUser({
    id: user.id,
    username: user.username,
    realName: user.realName,
    role: user.role,
    permissions,
  });

/**
 * 生成 JWT Token
 */
const generateToken = (
  userId: number,
  username: string,
  role: UserRole,
  authEpoch: string,
  permissions?: string[],
): string => {
  return createUserAccessToken({ userId, username, role, permissions, authEpoch });
};

/**
 * 用户登录
 * POST /api/auth/login
 */
router.post(
  '/login',
  requireBrowserSessionRequest,
  [body('password').notEmpty().withMessage('密码不能为空')],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // 普通入口只读密码原字节；username和旧验证码等未知字段均不读取。
      const { password } = parseStandaloneLoginRequestPayload(req.body);
      const identity = await readOrdinaryStandaloneLoginIdentity();
      if (identity.state === 'disabled') {
        return res.status(401).json({ success: false, message: '账号已被禁用，请联系管理员' });
      }
      if (identity.state !== 'ready') {
        return res.status(401).json({ success: false, message: '用户名或密码错误' });
      }
      const user = identity.user;

      const isValid = await user.validatePassword(password);
      if (!isValid) {
        return res.status(401).json({ success: false, message: '用户名或密码错误' });
      }

      const permissions = resolveStoredUserPermissions(user);

      const token = generateToken(
        user.id,
        user.username,
        user.role as UserRole,
        user.authEpoch,
        permissions,
      );

      setBrowserRefreshCookie(req, res, 'user', user.id, user.authEpoch);

      // Log successful login
      await logAction(
        user.id,
        user.username,
        '系统认证',
        '用户登录',
        `用户 ${user.username} 登录成功`,
        req.ip,
      );

      res.json(
        parseLoginSuccessResponse({
          success: true,
          data: {
            token,
            user: buildAuthenticatedUser(user, permissions),
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  },
);

/** 通过既有认证和权限后固定退役；不读取请求body或进入账号事务。 */
const userWriteRetired = (_req: Request, res: Response): void => {
  res.status(410).json({
    success: false,
    message: '单机版已停用用户管理写入',
    code: 'USER_MANAGEMENT_RETIRED',
  });
};

router.post(
  '/users',
  standaloneUserAuthMiddleware,
  requirePermission('users:manage'),
  userWriteRetired,
);

/** 通过原读取权限后固定退役，业务查询不会读取用户列表。 */
router.get('/users', standaloneUserAuthMiddleware, requirePermission('users:view'), (_req, res) => {
  res.status(410).json({
    success: false,
    message: '单机版已停用用户列表',
    code: 'USER_MANAGEMENT_RETIRED',
  });
});

// 用户管理写口沿用固定退役响应；本人改密仍走下方原PUT/password认证/事务/审计链。
router.put(
  '/users/:id',
  standaloneUserAuthMiddleware,
  requirePermission('users:manage'),
  userWriteRetired,
);
router.delete(
  '/users/:id',
  standaloneUserAuthMiddleware,
  requirePermission('users:manage'),
  userWriteRetired,
);

/**
 * 获取当前用户信息
 * GET /api/auth/me
 */
router.get('/me', standaloneUserAuthMiddleware, async (req, res, next) => {
  try {
    const actor = req.user;
    const identity = await readOrdinaryStandaloneProfileIdentity();
    if (identity.kind === 'missing') {
      return res.status(404).json({ success: false, message: '用户不存在' });
    }
    if (
      identity.kind === 'invalid' ||
      !actor ||
      actor.userId !== identity.user.id ||
      actor.username !== identity.user.username ||
      actor.role !== identity.user.role
    ) {
      return res.status(401).json({ success: false, message: '登录凭证已失效，请重新登录' });
    }
    if (identity.kind === 'disabled') {
      return res.status(401).json({ success: false, message: '账号已被禁用，请联系管理员' });
    }
    const { user } = identity;
    if (user.authEpoch !== actor.authEpoch) {
      return res.status(401).json({ success: false, message: '登录凭证已失效，请重新登录' });
    }

    const permissions = resolveStoredUserPermissions(user);

    res.json(
      parseCurrentUserSuccessResponse({
        success: true,
        data: {
          id: user.id,
          username: user.username,
          realName: user.realName,
          role: user.role,
          status: user.status,
          createdAt: user.createdAt,
          permissions,
        },
      }),
    );
  } catch (error) {
    next(error);
  }
});

/**
 * 刷新 Token
 * POST /api/auth/refresh
 */
router.post(
  '/refresh',
  requireBrowserSessionRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      let session: ReturnType<typeof readBrowserRefresh>;
      try {
        session = readBrowserRefresh(req, 'user');
      } catch {
        return res.status(401).json({ success: false, message: '登录已过期，请重新登录' });
      }
      const user = session.subjectId === 1 ? await readOrdinaryStandaloneSessionIdentity() : null;

      if (!user) {
        return res.status(401).json({ success: false, message: '用户不存在或已被禁用' });
      }
      if (user.authEpoch !== session.authEpoch) {
        return res.status(401).json({ success: false, message: '登录凭证已失效，请重新登录' });
      }

      const permissions = resolveStoredUserPermissions(user);

      const token = generateToken(
        user.id,
        user.username,
        user.role as UserRole,
        user.authEpoch,
        permissions,
      );

      const response = parseRefreshTokenSuccessResponse({ success: true, data: { token } });
      res.json({
        ...response,
        data: { ...response.data, user: buildAuthenticatedUser(user, permissions) },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * 修改密码
 * PUT /api/auth/password
 */
router.put(
  '/password',
  standaloneUserAuthMiddleware,
  [
    body('oldPassword').notEmpty().withMessage('旧密码不能为空'),
    body('newPassword').isLength({ min: 8 }).withMessage('新密码长度不能少于8个字符'),
  ],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { oldPassword, newPassword } = parseChangePasswordPayload(req.body);
      const actor = req.user!;

      await runAuditedUserMutation(
        actor,
        actor.userId,
        '修改密码',
        async (user, transaction) => {
          if (user.status !== 1) throw new ApiError(401, '账号已被禁用，请联系管理员');
          if (user.authEpoch !== actor.authEpoch) {
            throw new ApiError(401, '登录凭证已失效，请重新登录');
          }
          if (!(await user.validatePassword(oldPassword))) {
            throw new ApiError(400, '原密码错误');
          }
          user.password = newPassword;
          await user.save({ transaction, logging: false });
          return { result: undefined, credentialsChanged: true };
        },
        req.ip,
      );

      clearBrowserRefreshCookie(req, res, 'user');
      res.json(parseChangePasswordSuccessResponse({ success: true, message: '密码修改成功' }));
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

/**
 * 退出登录
 * POST /api/auth/logout
 */
router.post(
  '/logout',
  requireBrowserSessionRequest,
  standaloneUserAuthMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await logoutUserSession(req.user!.userId, req.user!.authEpoch);
      try {
        await logAction(
          req.user?.userId,
          req.user?.username,
          '系统认证',
          '退出登录',
          `用户 ${req.user?.username} 退出登录`,
          req.ip,
        );
      } catch (error) {
        logger.error('logout_action_log_failed', { error });
      }

      clearBrowserRefreshCookie(req, res, 'user');
      res.json(parseLogoutSuccessResponse({ success: true, message: '退出成功' }));
    } catch (error) {
      next(error);
    }
  },
);

export default router;
