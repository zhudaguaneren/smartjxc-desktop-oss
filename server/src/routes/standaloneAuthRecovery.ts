import { Router, type RequestHandler } from 'express';
import { body } from 'express-validator';
import { requireExactLocalRequestOrigin } from '../middleware/localRequestBoundary';
import { validateRequest } from '../middleware/validate';
import { clearBrowserRefreshCookie } from '../services/browserSessionService';
import { resetStandaloneAdminPassword } from '../services/standalonePasswordResetService';
import {
  getStandaloneAdminSetupState,
  setupStandaloneAdmin,
} from '../services/standaloneAdminSetupService';
import { ApiError } from '../utils/errors';
import { parseChangePasswordSuccessResponse } from '../../../shared/contracts/auth.runtime.js';

/** 仅由创建本轮API实例的入口注入边界，不能退回普通回环或JWT校验。 */
export function createStandaloneAuthRecoveryRouter(boundary: RequestHandler): Router {
  if (arguments.length !== 1 || typeof boundary !== 'function') {
    throw new TypeError('本机密码重置需要本轮启动实例边界');
  }
  const router = Router();
  const setupRequest: RequestHandler = (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.originalUrl.includes('?')) {
      res.status(400).json({ success: false, message: '首次设密不接受查询参数' });
      return;
    }
    next();
  };
  router.get('/setup', boundary, setupRequest, async (_req, res, next) => {
    try {
      res.json({ success: true, data: { state: await getStandaloneAdminSetupState() } });
    } catch (error) {
      if (error instanceof ApiError && error.statusCode < 500) {
        res
          .status(error.statusCode)
          .json({ success: false, message: error.message, code: error.code });
        return;
      }
      next(new ApiError(500, '首次设密状态查询失败', 'LOCAL_ADMIN_SETUP_FAILED', true, false));
    }
  });
  router.post(
    '/setup',
    boundary,
    requireExactLocalRequestOrigin,
    setupRequest,
    body()
      .custom((value: unknown) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        const keys = Object.keys(value);
        return (
          keys.length === 2 && keys.includes('newPassword') && keys.includes('confirmPassword')
        );
      })
      .withMessage('请仅提交两次新密码'),
    body('newPassword').isString().bail().isLength({ min: 8 }).withMessage('新密码至少8个字符'),
    body('confirmPassword').isString().withMessage('请再次输入新密码'),
    validateRequest,
    async (req, res, next) => {
      try {
        const payload = req.body as { newPassword: string; confirmPassword: string };
        await setupStandaloneAdmin(payload.newPassword, payload.confirmPassword, req.ip);
        clearBrowserRefreshCookie(req, res, 'user');
        res.json({ success: true, message: '管理员密码已设置，请登录' });
      } catch (error) {
        if (error instanceof ApiError && error.statusCode < 500) {
          res
            .status(error.statusCode)
            .json({ success: false, message: error.message, code: error.code });
          return;
        }
        next(new ApiError(500, '首次设密失败', 'LOCAL_ADMIN_SETUP_FAILED', true, false));
      }
    },
  );
  router.post(
    '/password-reset',
    boundary,
    requireExactLocalRequestOrigin,
    (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      if (req.originalUrl.includes('?')) {
        res.status(400).json({ success: false, message: '本机密码重置不接受查询参数' });
        return;
      }
      next();
    },
    body()
      .custom((value: unknown) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        const keys = Object.keys(value);
        return (
          keys.length === 2 && keys.includes('newPassword') && keys.includes('confirmPassword')
        );
      })
      .withMessage('请仅提交两次新密码'),
    body('newPassword').isString().bail().isLength({ min: 8 }).withMessage('新密码至少8个字符'),
    body('confirmPassword').isString().withMessage('请再次输入新密码'),
    validateRequest,
    async (req, res, next) => {
      try {
        const payload = req.body as { newPassword: string; confirmPassword: string };
        await resetStandaloneAdminPassword(payload.newPassword, payload.confirmPassword, req.ip);
        clearBrowserRefreshCookie(req, res, 'user');
        res.json(
          parseChangePasswordSuccessResponse({
            success: true,
            message: '密码重置成功，请重新登录',
          }),
        );
      } catch (error) {
        if (error instanceof ApiError && error.statusCode < 500) {
          res
            .status(error.statusCode)
            .json({ success: false, message: error.message, code: error.code });
          return;
        }
        // 不把驱动/钩子原异常及cause送入通用日志或开发debug响应。
        next(new ApiError(500, '本机密码重置失败', 'LOCAL_PASSWORD_RESET_FAILED', true, false));
      }
    },
  );
  return router;
}
