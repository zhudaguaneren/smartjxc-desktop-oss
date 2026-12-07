import { NextFunction, Request, Response, Router } from 'express';
import {
  BackupLog,
  Category,
  Customer,
  FinanceLog,
  Product,
  PurchaseOrder,
  SalesOrder,
  StockLog,
  Supplier,
  SystemConfig,
  User,
} from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { logger } from '../../utils/logger';
import { formatFileSize } from './databaseRouteSupport';
import { SchedulerService } from '../../services/scheduler';

export const registerDatabaseOverviewRoutes = (router: Router): void => {
  // ==================== 数据库状态 ====================

  // 获取数据库概览信息
  router.get(
    '/overview',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        // 统计各表数据量
        const [
          productCount,
          categoryCount,
          supplierCount,
          customerCount,
          purchaseCount,
          salesCount,
          stockLogCount,
          financeLogCount,
          userCount,
        ] = await Promise.all([
          Product.count(),
          Category.count(),
          Supplier.count(),
          Customer.count(),
          PurchaseOrder.count(),
          SalesOrder.count(),
          StockLog.count(),
          FinanceLog.count(),
          User.count(),
        ]);

        // 获取最近备份信息
        const lastBackup = await BackupLog.findOne({
          where: { status: 'success' },
          order: [['createdAt', 'DESC']],
        });

        // 备份总数
        const backupCount = await BackupLog.count({ where: { status: 'success' } });

        // 获取自动备份配置
        const autoBackupEnabled = await SystemConfig.findOne({
          where: { configKey: 'auto_backup_enabled' },
        });
        const autoBackupFrequency = await SystemConfig.findOne({
          where: { configKey: 'auto_backup_frequency' },
        });
        const autoBackupTime = await SystemConfig.findOne({
          where: { configKey: 'auto_backup_time' },
        });
        const autoBackupRetention = await SystemConfig.findOne({
          where: { configKey: 'auto_backup_retention' },
        });

        res.json({
          success: true,
          data: {
            statistics: {
              productCount,
              categoryCount,
              supplierCount,
              customerCount,
              purchaseCount,
              salesCount,
              stockLogCount,
              financeLogCount,
              userCount,
            },
            backup: {
              lastBackup: lastBackup
                ? {
                    filename: lastBackup.filename,
                    filesize: formatFileSize(lastBackup.filesize),
                    createdAt: lastBackup.createdAt,
                  }
                : null,
              backupCount,
            },
            autoBackupSettings: {
              enabled: autoBackupEnabled?.getParsedValue() ?? false,
              frequency: autoBackupFrequency?.configValue ?? 'daily',
              time: autoBackupTime?.configValue ?? '02:00',
              retention: autoBackupRetention?.getParsedValue() ?? 30,
            },
            autoBackupScheduler: SchedulerService.getBackupStatus(),
            databaseStatus: 'normal',
          },
        });
      } catch (error) {
        logger.error('database_overview_failed', { error });
        next(error);
      }
    },
  );
};
