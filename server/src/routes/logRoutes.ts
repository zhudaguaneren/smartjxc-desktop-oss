import express from 'express';
import {
  getLogs,
  getLogFilterOptions,
  deleteLogsByDate,
  deleteOldLogs,
} from '../controllers/logController';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { registerClientDiagnosticRoutes } from './clientDiagnosticRoutes';

const router = express.Router();

registerClientDiagnosticRoutes(router);

// 获取日志列表
router.get('/', authMiddleware, requirePermission('logs:view'), getLogs);

// 获取日志筛选候选项
router.get('/filter-options', authMiddleware, requirePermission('logs:view'), getLogFilterOptions);

// 按日期范围删除日志
router.delete('/by-date', authMiddleware, requirePermission('logs:delete'), deleteLogsByDate);

// 删除指定天数之前的旧日志
router.delete('/old', authMiddleware, requirePermission('logs:delete'), deleteOldLogs);

export default router;
