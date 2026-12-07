import { Router, type Request, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { getLocalRequestOrigin } from '../middleware/localRequestBoundary';
import { verifyUserAccessToken } from '../services/authTokenService';
import { clearBrowserRefreshCookie } from '../services/browserSessionService';
import {
  resetStandaloneFactoryDataWithOutcome,
  type FactoryResetActor,
} from '../services/standaloneFactoryResetService';
import type {
  MaintenanceExecution,
  StandaloneMaintenanceCoordinator,
} from '../services/standaloneMaintenanceCoordinator';
import { ApiError } from '../utils/errors';
import { logger } from '../utils/logger';

const endpoint = '/api/database/reset/factory';
const confirmation = '确认恢复出厂设置';

export function isStandaloneFactoryResetRequest(req: Request): boolean {
  return req.method === 'POST' && req.originalUrl === endpoint;
}

function reject(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ success: false, code, message });
}

function rejectSession(res: Response): void {
  reject(res, 401, 'FACTORY_RESET_SESSION_INVALID', '登录状态已失效，请重新登录');
}

function rejectConfirmedWork(res: Response, error: unknown): void {
  if (error instanceof ApiError) {
    if (error.statusCode === 401 && error.code === 'FACTORY_RESET_SESSION_INVALID') {
      rejectSession(res);
      return;
    }
    if (error.statusCode === 403 && error.code === 'FACTORY_RESET_PASSWORD_INVALID') {
      reject(res, 403, 'FACTORY_RESET_PASSWORD_INVALID', '密码验证失败');
      return;
    }
    if (error.statusCode === 409 && error.code === 'LOCAL_ADMIN_STATE_INVALID') {
      reject(res, 409, 'LOCAL_ADMIN_STATE_INVALID', '本机管理员状态异常，已拒绝出厂重置');
      return;
    }
  }
  reject(res, 409, 'LOCAL_FACTORY_RESET_ROLLED_BACK', '出厂重置未完成，原数据已保留');
}

function deliver(
  res: Response,
  state: 'not-started' | 'unknown' | 'rejected' | 'completed',
  reply: () => void,
): void {
  if (res.destroyed || res.writableEnded) return;
  if (!res.headersSent) {
    try {
      reply();
      return;
    } catch {
      // 原事务结果已确定时，回执交付失败不能改变它或再发送一个响应。
    }
  }
  try {
    logger.warn('factory_reset_receipt_delivery_failed', { state });
  } catch {
    // 诊断失败也不改变实际传输终态。
  }
  if (!res.destroyed) res.destroy();
}

function getBearer(req: Request): string | undefined {
  let count = 0;
  for (let index = 0; index < req.rawHeaders.length; index += 2) {
    if (req.rawHeaders[index].toLowerCase() === 'authorization') count += 1;
  }
  const header = req.headers.authorization;
  if (count !== 1 || !header || header.length > 8192 + 'Bearer '.length) return undefined;
  return /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header)?.[1];
}

/** 完整固定路由由正式入口置于共享守卫前。别名始终回到普通准入。 */
export function createStandaloneFactoryResetRouter(
  boundary: RequestHandler,
  jsonParser: RequestHandler,
  maintenance: StandaloneMaintenanceCoordinator,
  apiLimiter: RequestHandler,
  timeoutMs = 25000,
): Router {
  const router = Router();
  // 路由回调之前拦截别名。Express 会先为 OPTIONS 收集 Allow，
  // 只在 post 内判精确路径会让隐式 OPTIONS 避开后续共享守卫。
  router.use(endpoint, (req, res, next) => {
    if (!isStandaloneFactoryResetRequest(req)) {
      next('router');
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.post(
    endpoint,
    // 与原/api挂载复用同一限流实例。别名在上面的middleware已返回共享链。
    apiLimiter,
    boundary,
    (req, res, next) => {
      const origin = getLocalRequestOrigin(req);
      if (origin === undefined || req.headers.origin !== origin) {
        reject(res, 403, 'LOCAL_REQUEST_REJECTED', '本机请求来源无效');
        return;
      }
      if (!req.is('application/json')) {
        reject(res, 415, 'LOCAL_FACTORY_RESET_JSON_REQUIRED', '出厂重置需要 JSON 请求');
        return;
      }
      next();
    },
    jsonParser,
    async (req, res) => {
      const input: unknown = req.body;
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.keys(input).length !== 2 ||
        !Object.prototype.hasOwnProperty.call(input, 'password') ||
        !Object.prototype.hasOwnProperty.call(input, 'confirmText')
      ) {
        reject(res, 400, 'INVALID_FACTORY_RESET_REQUEST', '出厂重置确认内容无效');
        return;
      }
      const { password, confirmText } = input as Record<string, unknown>;
      if (
        typeof password !== 'string' ||
        password.length === 0 ||
        Buffer.byteLength(password, 'utf8') > 72 ||
        confirmText !== confirmation
      ) {
        reject(res, 400, 'INVALID_FACTORY_RESET_REQUEST', '出厂重置确认内容无效');
        return;
      }
      const token = getBearer(req);
      if (!token) {
        rejectSession(res);
        return;
      }
      let actor: FactoryResetActor;
      let expiresAt: number;
      try {
        const verified = verifyUserAccessToken(token);
        if (
          verified.userId !== 1 ||
          typeof verified.authEpoch !== 'string' ||
          !verified.authEpoch ||
          verified.expiresAt === null ||
          !Number.isFinite(verified.expiresAt) ||
          verified.expiresAt <= Date.now()
        ) {
          rejectSession(res);
          return;
        }
        actor = { userId: 1, username: 'admin', authEpoch: verified.authEpoch };
        expiresAt = verified.expiresAt;
      } catch (error) {
        if (error instanceof jwt.JsonWebTokenError) rejectSession(res);
        else reject(res, 500, 'LOCAL_FACTORY_RESET_AUTH_FAILED', '本机出厂认证失败');
        return;
      }

      const controller = new AbortController();
      const abandon = () => controller.abort();
      req.once('aborted', abandon);
      res.once('close', abandon);
      if (req.aborted || res.destroyed) abandon();
      let workEntered = false;
      let result: MaintenanceExecution<void>;
      try {
        result = await maintenance.runExclusive(
          () => {
            workEntered = true;
            return resetStandaloneFactoryDataWithOutcome(
              actor,
              password,
              confirmation,
              req.ip,
              expiresAt,
            );
          },
          { timeoutMs, signal: controller.signal },
        );
      } catch {
        if (!workEntered) {
          deliver(res, 'not-started', () =>
            reject(res, 409, 'LOCAL_FACTORY_RESET_UNAVAILABLE', '出厂重置未启动'),
          );
        } else {
          deliver(res, 'unknown', () =>
            reject(res, 500, 'LOCAL_FACTORY_RESET_OUTCOME_UNKNOWN', '出厂重置结果未确认'),
          );
        }
        return;
      } finally {
        req.removeListener('aborted', abandon);
        res.removeListener('close', abandon);
      }
      if (result.scheduler.kind !== 'resumed') {
        try {
          logger.warn('factory_reset_scheduler_unavailable', { state: result.scheduler.kind });
        } catch {
          // 调度诊断失败不改变已经确认的事务结果。
        }
      }
      const work = result.work;
      deliver(res, work.kind, () => {
        if (work.kind === 'rejected') {
          rejectConfirmedWork(res, work.error);
          return;
        }
        clearBrowserRefreshCookie(req, res, 'user');
        res.status(200).json({
          success: true,
          message: '已恢复出厂设置',
          data: { state: 'setup-required' },
        });
      });
    },
  );
  return router;
}
