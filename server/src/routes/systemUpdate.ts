import express, { type Application, type Router } from 'express';
import { authMiddleware, requireRole } from '../middleware/auth';

export const createSystemUpdateRouter = (): Router => {
  const router = express.Router();
  // 保留旧入口的认证和管理员边界，不再初始化或调用 updater 客户端。
  router.use(
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    authMiddleware,
    requireRole('admin'),
    (_req, res) => {
      res.status(410).json({
        success: false,
        code: 'SYSTEM_UPDATE_RETIRED',
        message: '单机版已移除在线升级，请使用新版安装包更新',
      });
    },
  );
  return router;
};

export const mountRetiredSystemUpdateRoutes = (app: Pick<Application, 'use'>): void => {
  const router = createSystemUpdateRouter();
  app.use('/api/system-update', router);
  // 必须在 SPA 回退前接管旧进度地址，不能返回 HTML 或转发到 updater。
  app.use('/system-update-progress', router);
};
