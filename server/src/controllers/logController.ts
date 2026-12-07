import { deleteLogsOlderThan } from '../services/logCleanupService';
import { Request, Response } from 'express';
import { Op, type WhereOptions } from 'sequelize';
import SystemLog from '../models/SystemLog';
import type { SystemLogAttributes } from '../models/SystemLog';

const zhStrokeCollator = new Intl.Collator('zh-u-co-stroke');

const toSortedList = (values: Set<string>) =>
  Array.from(values)
    .filter(Boolean)
    .sort((left, right) => zhStrokeCollator.compare(left, right));

const buildFilterOptions = (
  rows: Array<Pick<SystemLogAttributes, 'module' | 'action' | 'username'>>,
) => {
  const modules = new Set<string>();
  const actions = new Set<string>();
  const usernames = new Set<string>();
  const moduleToActionsMap = new Map<string, Set<string>>();
  const actionToModulesMap = new Map<string, Set<string>>();

  for (const row of rows) {
    if (row.module) {
      modules.add(row.module);
    }

    if (row.action) {
      actions.add(row.action);
    }

    if (row.username) {
      usernames.add(row.username);
    }

    if (row.module && row.action) {
      const actionSet = moduleToActionsMap.get(row.module) ?? new Set<string>();
      actionSet.add(row.action);
      moduleToActionsMap.set(row.module, actionSet);

      const moduleSet = actionToModulesMap.get(row.action) ?? new Set<string>();
      moduleSet.add(row.module);
      actionToModulesMap.set(row.action, moduleSet);
    }
  }

  return {
    modules: toSortedList(modules),
    actions: toSortedList(actions),
    usernames: toSortedList(usernames),
    moduleToActions: Object.fromEntries(
      Array.from(moduleToActionsMap.entries()).map(([module, actionSet]) => [
        module,
        toSortedList(actionSet),
      ]),
    ),
    actionToModules: Object.fromEntries(
      Array.from(actionToModulesMap.entries()).map(([action, moduleSet]) => [
        action,
        toSortedList(moduleSet),
      ]),
    ),
  };
};

const parseLogCleanupDays = (value: unknown): number | null => {
  const days = value === undefined ? 90 : Number(value);
  return Number.isInteger(days) && days >= 1 && days <= 3650 ? days : null;
};

const parseLogDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

// 保留旧入口供现有调用者迁移。
export { cleanupOldLogs } from '../services/logCleanupService';

// 按日期删除日志
export const deleteLogsByDate = async (req: Request, res: Response) => {
  try {
    const { startDate, endDate } = req.body;

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: '请提供开始日期和结束日期',
      });
    }

    const start = parseLogDate(startDate);
    const end = parseLogDate(endDate);
    if (!start || !end || start > end) {
      return res.status(400).json({
        success: false,
        message: '日期范围无效',
      });
    }

    // 设置结束日期为当天的最后一刻
    end.setHours(23, 59, 59, 999);

    const deletedCount = await SystemLog.destroy({
      where: {
        createdAt: {
          [Op.between]: [start, end],
        },
      },
    });

    // 记录删除操作日志
    await SystemLog.create({
      userId: req.user?.userId,
      username: req.user?.username || 'system',
      module: '系统日志',
      action: '删除日志',
      details: `删除了 ${startDate} 至 ${endDate} 期间的 ${deletedCount} 条日志`,
      ip: req.ip || req.socket?.remoteAddress,
      status: 'success',
    });

    res.json({
      success: true,
      message: `成功删除 ${deletedCount} 条日志`,
      data: { deletedCount },
    });
  } catch (error) {
    console.error('Error deleting logs by date:', error);
    res.status(500).json({
      success: false,
      message: '删除日志失败',
    });
  }
};

// 删除90天以上的日志（手动触发）
export const deleteOldLogs = async (req: Request, res: Response) => {
  try {
    const days = parseLogCleanupDays(req.body.days);
    if (days === null) {
      return res.status(400).json({
        success: false,
        message: '清理天数必须是 1 到 3650 之间的整数',
      });
    }

    const deletedCount = await deleteLogsOlderThan(days);

    // 记录删除操作日志
    await SystemLog.create({
      userId: req.user?.userId,
      username: req.user?.username || 'system',
      module: '系统日志',
      action: '清理旧日志',
      details: `删除了 ${days} 天之前的 ${deletedCount} 条日志`,
      ip: req.ip || req.socket?.remoteAddress,
      status: 'success',
    });

    res.json({
      success: true,
      message: `成功删除 ${deletedCount} 条 ${days} 天之前的日志`,
      data: { deletedCount },
    });
  } catch (error) {
    console.error('Error deleting old logs:', error);
    res.status(500).json({
      success: false,
      message: '删除旧日志失败',
    });
  }
};

export const getLogs = async (req: Request, res: Response) => {
  try {
    const { module, action, startDate, endDate, username, page = 1, pageSize = 20 } = req.query;
    const readQueryString = (value: typeof module) =>
      typeof value === 'string' ? value : undefined;
    const moduleValue = readQueryString(module);
    const actionValue = readQueryString(action);
    const startDateValue = readQueryString(startDate);
    const endDateValue = readQueryString(endDate);
    const usernameValue = readQueryString(username);

    const where: WhereOptions<SystemLogAttributes> = {};

    if (moduleValue) {
      where.module = moduleValue;
    }

    if (actionValue) {
      where.action = { [Op.like]: `%${actionValue}%` };
    }

    if (usernameValue) {
      where.username = { [Op.like]: `%${usernameValue}%` };
    }

    if (startDateValue && endDateValue) {
      where.createdAt = {
        [Op.between]: [new Date(startDateValue), new Date(endDateValue)],
      };
    } else if (startDateValue) {
      where.createdAt = {
        [Op.gte]: new Date(startDateValue),
      };
    } else if (endDateValue) {
      where.createdAt = {
        [Op.lte]: new Date(endDateValue),
      };
    }

    const offset = (Number(page) - 1) * Number(pageSize);
    const limit = Number(pageSize);

    const { count, rows } = await SystemLog.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      offset,
      limit,
    });

    res.json({
      success: true,
      data: {
        list: rows,
        total: count,
        page: Number(page),
        pageSize: Number(pageSize),
      },
    });
  } catch (error) {
    console.error('Error fetching logs:', error);
    res.status(500).json({ message: 'Error fetching logs' });
  }
};

export const getLogFilterOptions = async (_req: Request, res: Response) => {
  try {
    const rows = await SystemLog.findAll({
      attributes: ['module', 'action', 'username'],
      raw: true,
    });

    res.json({
      success: true,
      data: buildFilterOptions(
        rows as Array<Pick<SystemLogAttributes, 'module' | 'action' | 'username'>>,
      ),
    });
  } catch (error) {
    console.error('Error fetching log filter options:', error);
    res.status(500).json({
      success: false,
      message: '获取日志筛选候选失败',
    });
  }
};
