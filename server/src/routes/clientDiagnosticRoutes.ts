import type { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { parseClientDiagnostic } from '../../../shared/contracts/client-diagnostics.runtime';
import { authMiddleware } from '../middleware/auth';
import SystemLog from '../models/SystemLog';
import { logger } from '../utils/logger';

export const registerClientDiagnosticRoutes = (router: Router): void => {
  const limiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: '诊断上报过于频繁，请稍后重试' },
  });

  router.post('/client-errors', authMiddleware, limiter, async (req, res) => {
    if (!req.user) {
      res.status(401).json({ success: false, message: '未授权访问，请先登录' });
      return;
    }
    const diagnostic = parseClientDiagnostic(req.body);
    if (!diagnostic) {
      res.status(400).json({ success: false, message: '诊断数据格式无效' });
      return;
    }

    try {
      await SystemLog.create({
        userId: req.user.userId,
        username: req.user.username,
        module: '前端诊断',
        action: '页面异常',
        status: 'failure',
        details: JSON.stringify(diagnostic),
      });
    } catch {
      // 存储异常可能携带 SQL 和原始输入，只保留固定故障分类。
      logger.error('client_diagnostic_write_failed', { category: 'storage-unavailable' });
      res.status(503).json({ success: false, message: '诊断暂时无法保存' });
      return;
    }

    res.status(204).end();
  });
};
