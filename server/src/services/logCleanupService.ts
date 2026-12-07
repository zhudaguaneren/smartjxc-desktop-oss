import { Op } from 'sequelize';
import SystemLog from '../models/SystemLog';

// 保留原有本地日历天计算，手动清理失败由控制器处理。
export const deleteLogsOlderThan = async (days: number): Promise<number> => {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - days);
  return SystemLog.destroy({ where: { createdAt: { [Op.lt]: cutoffDate } } });
};

// 自动删除90天以上的日志
export const cleanupOldLogs = async () => {
  try {
    const deletedCount = await deleteLogsOlderThan(90);

    if (deletedCount > 0) {
      console.log(`[Log Cleanup] Automatically deleted ${deletedCount} logs older than 90 days`);
    }

    return deletedCount;
  } catch (error) {
    console.error('[Log Cleanup] Error cleaning up old logs:', error);
    return 0;
  }
};
