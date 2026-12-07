import { NextFunction, Request, Response, Router } from 'express';
import { Op } from 'sequelize';
import { SystemConfig } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { SchedulerService } from '../../services/scheduler';
import { type AutoBackupSettings } from './databaseRouteSupport';
import sequelize from '../../config/database';
import {
  DEFAULT_AUTO_BACKUP_SETTINGS,
  parseAutoBackupSettingsInput,
  parseStoredAutoBackupSettings,
} from '../../services/autoBackupSettings';

export const registerDatabaseSettingsRoutes = (router: Router): void => {
  // ==================== 自动备份设置 ====================

  // 获取自动备份设置
  router.get(
    '/settings/auto-backup/status',
    authMiddleware,
    requirePermission('database:manage'),
    (_req: Request, res: Response) => {
      res.json({ success: true, data: SchedulerService.getBackupStatus() });
    },
  );

  router.get(
    '/settings/auto-backup',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const configs = await SystemConfig.findAll({
          where: {
            configKey: {
              [Op.in]: [
                'auto_backup_enabled',
                'auto_backup_frequency',
                'auto_backup_time',
                'auto_backup_retention',
              ],
            },
          },
        });

        const parsed = parseStoredAutoBackupSettings(configs);
        const settings: AutoBackupSettings = parsed.ok
          ? parsed.value
          : DEFAULT_AUTO_BACKUP_SETTINGS;
        res.json({
          success: true,
          data: settings,
          scheduler: SchedulerService.getBackupStatus(),
          ...(parsed.ok ? {} : { degraded: true, warning: parsed.reason }),
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 更新自动备份设置
  router.put(
    '/settings/auto-backup',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { enabled, frequency, time, retention } = req.body;
        const parsed = parseAutoBackupSettingsInput({ enabled, frequency, time, retention });
        if (!parsed.ok) {
          return res.status(400).json({ success: false, message: parsed.reason });
        }

        const updates = [
          {
            key: 'auto_backup_enabled',
            value: String(parsed.value.enabled),
            type: 'boolean' as const,
          },
          { key: 'auto_backup_frequency', value: parsed.value.frequency, type: 'string' as const },
          { key: 'auto_backup_time', value: parsed.value.time, type: 'string' as const },
          {
            key: 'auto_backup_retention',
            value: String(parsed.value.retention),
            type: 'number' as const,
          },
        ];

        await sequelize.transaction(async (transaction) => {
          for (const update of updates) {
            await SystemConfig.upsert(
              {
                configKey: update.key,
                configValue: update.value,
                configType: update.type,
              },
              { transaction },
            );
          }
        });

        await SchedulerService.reloadBackup();

        res.json({ success: true, message: '自动备份设置已更新' });
      } catch (error) {
        next(error);
      }
    },
  );
};
