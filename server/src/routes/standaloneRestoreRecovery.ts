import { Router, type Request, type RequestHandler, type Response } from 'express';
import { loginLimiter } from '../middleware/rateLimiter';
import { requireExactLocalRequestOrigin } from '../middleware/localRequestBoundary';
import {
  authenticateStandaloneRestoreRequest,
  getAuthenticatedRequestPurpose,
  standaloneRestoreAuthMiddleware,
} from '../middleware/auth';
import {
  createStandaloneRestoreSession,
  STANDALONE_RESTORE_SESSION_PURPOSE,
} from '../services/standaloneRestoreSessionService';
import type {
  MaintenanceExecution,
  StandaloneMaintenanceCoordinator,
} from '../services/standaloneMaintenanceCoordinator';
import type { RestoreSummary } from './database/databaseRouteSupport';
import {
  databaseRestoreHandler,
  restoreDatabaseWithOutcome,
  sendDatabaseRestoreOutcome,
  type RestoreOutcome,
} from './database/restoreRoutes';
import { ApiError } from '../utils/errors';
import { logger } from '../utils/logger';

const basePath = '/api/auth/local/full-restore';
const restoreFields = ['backupId', 'password'] as const;
const invalidRestoreRequest = () =>
  new ApiError(400, '本机完整恢复请求无效', 'LOCAL_FULL_RESTORE_REQUEST_INVALID');
const invalidRestoreSession = () =>
  new ApiError(401, '本机完整恢复凭据无效', 'LOCAL_FULL_RESTORE_SESSION_INVALID');
const restoreAuthenticationFailed = () =>
  new ApiError(500, '本机完整恢复认证失败', 'LOCAL_FULL_RESTORE_AUTH_FAILED', true, false);
const restoreUnavailable = () =>
  new ApiError(409, '本机完整恢复未启动', 'LOCAL_FULL_RESTORE_UNAVAILABLE');

function reject(res: Response, error: ApiError): void {
  res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
}

const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};

function validRequest(req: Request, path: string, keys: readonly string[]): boolean {
  const value: unknown = req.body;
  if (req.originalUrl !== path || !value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const fields = Object.keys(value);
  if (fields.length !== keys.length || !keys.every((key) => fields.includes(key))) return false;
  const body = value as Record<string, unknown>;
  return !(
    typeof body.password !== 'string' ||
    body.password.length === 0 ||
    Buffer.byteLength(body.password, 'utf8') > 72 ||
    (keys.includes('username') &&
      (typeof body.username !== 'string' || body.username.trim() === '')) ||
    (keys.includes('backupId') &&
      (typeof body.backupId !== 'number' ||
        !Number.isSafeInteger(body.backupId) ||
        body.backupId <= 0))
  );
}

const requestPolicy =
  (path: string, keys: readonly string[]): RequestHandler =>
  (req, res, next) => {
    if (!validRequest(req, path, keys)) {
      reject(res, invalidRestoreRequest());
      return;
    }
    next();
  };

function createRestoreRecoveryRouter(boundary: RequestHandler, execute: RequestHandler): Router {
  const router = Router();
  router.post(
    '/session',
    boundary,
    requireExactLocalRequestOrigin,
    noStore,
    loginLimiter,
    requestPolicy(`${basePath}/session`, ['username', 'password']),
    async (req, res, next) => {
      try {
        const payload = req.body as Record<string, unknown>;
        const accessToken = await createStandaloneRestoreSession(
          payload.username,
          payload.password,
        );
        res.json({ success: true, data: { accessToken } });
      } catch (error) {
        if (error instanceof ApiError && error.statusCode < 500) {
          res.status(error.statusCode).json({
            success: false,
            message: error.message,
            code: error.code,
          });
          return;
        }
        next(restoreAuthenticationFailed());
      }
    },
  );
  router.post(
    '/',
    boundary,
    requireExactLocalRequestOrigin,
    noStore,
    standaloneRestoreAuthMiddleware,
    (req, res, next) => {
      if (getAuthenticatedRequestPurpose(req) !== STANDALONE_RESTORE_SESSION_PURPOSE) {
        reject(res, invalidRestoreSession());
        return;
      }
      next();
    },
    requestPolicy(basePath, restoreFields),
    execute,
  );
  return router;
}

/** 保留原装配供恢复链的独立验证。 */
export function createStandaloneRestoreRecoveryRouter(boundary: RequestHandler): Router {
  if (arguments.length !== 1 || typeof boundary !== 'function') {
    throw new TypeError('本机完整恢复需要本轮启动实例边界');
  }
  return createRestoreRecoveryRouter(boundary, databaseRestoreHandler);
}

/** 共享链签发会话并保留旧别名拒绝，执行只能经独占入口。 */
export function createStandaloneRestoreSharedRouter(boundary: RequestHandler): Router {
  return createRestoreRecoveryRouter(boundary, (_req, res) => reject(res, restoreUnavailable()));
}

async function executeStandaloneRestore(req: Request): Promise<RestoreOutcome> {
  try {
    await authenticateStandaloneRestoreRequest(req);
  } catch (error) {
    return {
      kind: 'rejected',
      error: error instanceof ApiError ? error : restoreAuthenticationFailed(),
    };
  }
  if (getAuthenticatedRequestPurpose(req) !== STANDALONE_RESTORE_SESSION_PURPOSE) {
    return { kind: 'rejected', error: invalidRestoreSession() };
  }
  if (!validRequest(req, basePath, restoreFields)) {
    return { kind: 'rejected', error: invalidRestoreRequest() };
  }
  return restoreDatabaseWithOutcome(req);
}

function deliver(
  res: Response,
  state: 'not-started' | 'unknown' | RestoreOutcome['kind'],
  reply: () => void,
): void {
  if (res.destroyed || res.writableEnded) return;
  if (!res.headersSent) {
    try {
      reply();
      return;
    } catch {
      // 回执交付失败不能改变已确认结果或再发送一份响应。
    }
  }
  try {
    logger.warn('full_restore_receipt_delivery_failed', { state });
  } catch {
    // 诊断失败不改变传输终态。
  }
  if (!res.destroyed) res.destroy();
}

/** 根路由位于共享守卫前，只有固定执行 POST 进入本独占链。 */
export function createStandaloneExclusiveRestoreRouter(
  boundary: RequestHandler,
  apiJsonParser: RequestHandler,
  urlencodedParser: RequestHandler,
  maintenance: StandaloneMaintenanceCoordinator,
  apiLimiter: RequestHandler,
  timeoutMs = 25000,
): Router {
  const router = Router();
  router.use(basePath, (req, _res, next) => {
    // 在 Express 归集隐式 OPTIONS 之前将非精确请求交还原共享链。
    if (req.method !== 'POST' || req.originalUrl !== basePath) {
      next('router');
      return;
    }
    next();
  });
  router.post(
    basePath,
    apiJsonParser,
    urlencodedParser,
    apiLimiter,
    boundary,
    requireExactLocalRequestOrigin,
    noStore,
    async (req, res, next) => {
      const controller = new AbortController();
      const abandon = () => controller.abort();
      req.once('aborted', abandon);
      res.once('close', abandon);
      if (req.aborted || res.destroyed) abandon();
      let entered = false;
      let result: MaintenanceExecution<RestoreSummary>;
      try {
        result = await maintenance.runExclusive(
          () => {
            entered = true;
            return executeStandaloneRestore(req);
          },
          { timeoutMs, signal: controller.signal },
        );
      } catch {
        if (entered) {
          deliver(res, 'unknown', () =>
            reject(
              res,
              new ApiError(500, '本机完整恢复结果未确认', 'LOCAL_FULL_RESTORE_OUTCOME_UNKNOWN'),
            ),
          );
        } else {
          deliver(res, 'not-started', () => reject(res, restoreUnavailable()));
        }
        return;
      } finally {
        req.removeListener('aborted', abandon);
        res.removeListener('close', abandon);
      }
      if (result.scheduler.kind !== 'resumed') {
        try {
          logger.warn('full_restore_scheduler_unavailable', { state: result.scheduler.kind });
        } catch {
          // 调度诊断失败不改变已确认的恢复结果。
        }
      }
      // 协调器原样交还 executeStandaloneRestore 的结果，只在类型中擦除了 error。
      const work = result.work as RestoreOutcome;
      deliver(res, work.kind, () => {
        if (work.kind === 'rejected' && work.error instanceof ApiError) {
          if (
            work.error.code === 'LOCAL_FULL_RESTORE_SESSION_INVALID' ||
            work.error.code === 'LOCAL_FULL_RESTORE_REQUEST_INVALID'
          ) {
            reject(res, work.error);
          } else {
            next(work.error);
          }
          return;
        }
        sendDatabaseRestoreOutcome(work, res);
      });
    },
  );
  return router;
}
