import cron, { ScheduledTask } from 'node-cron';
import { BackupLog, SystemConfig } from '../models';
import { BackupService } from './backupService';
import { cleanupOldLogs } from './logCleanupService';
import { Op } from 'sequelize';
import {
  parseStoredAutoBackupSettings,
  toAutoBackupCron,
  type ValidAutoBackupSettings,
} from './autoBackupSettings';
import { AUTO_BACKUP_TIMEZONE, isStartupBackupDue } from './startupBackupDue';

export type SchedulerMaintenanceState =
  | 'draining'
  | 'pause-failed'
  | 'paused'
  | 'resuming'
  | 'resumed'
  | 'closed';

export interface SchedulerMaintenanceHandle {
  readonly ready: Promise<void>;
  readonly state: SchedulerMaintenanceState;
  retryStop(): Promise<void>;
  resume(): Promise<boolean>;
}

type MaintenancePause = {
  ready: Promise<void>;
  phase: SchedulerMaintenanceState;
  failure?: unknown;
  resuming?: Promise<boolean>;
  attemptResources: Set<ScheduledTask>;
  attemptCleanup: Set<ScheduledTask>;
};

class SchedulerTaskControlError extends Error {
  constructor(readonly errors: readonly unknown[]) {
    super('调度任务控制发生多个错误');
    this.name = 'SchedulerTaskControlError';
  }
}

class SchedulerResumeResourceFailure extends Error {
  constructor(readonly failure: unknown) {
    super('维护调度资源处理失败');
    this.name = 'SchedulerResumeResourceFailure';
  }
}

export class SchedulerService {
  private static shuttingDown = false;
  private static generation = 0;
  private static maintenance: MaintenancePause | null = null;
  private static maintenanceControl: Promise<boolean> | undefined;
  private static shutdownControl: Promise<void> | undefined;
  private static maintenanceTasks = new Set<ScheduledTask>();
  private static startupRequested = false;
  private static startupBackupPending = false;
  private static startupCleanupPending = false;
  private static activeJobs = new Set<Promise<void>>();
  private static backupTask: ScheduledTask | null = null;
  private static logCleanupTask: ScheduledTask | null = null;
  private static backupRunning = false;
  private static initialization: Promise<void> | null = null;
  private static backupScheduling: Promise<boolean> = Promise.resolve(true);
  private static backupStatus: {
    state: 'disabled' | 'scheduled' | 'degraded';
    cronExpression?: string;
    reason?: string;
  } = { state: 'disabled' };

  static getBackupStatus() {
    return { ...this.backupStatus, running: this.backupRunning };
  }

  /**
   * 初始化调度器
   */
  static init(): Promise<void> {
    if (this.shuttingDown) return Promise.resolve();
    if (!this.startupRequested) {
      this.startupRequested = true;
      this.startupBackupPending = true;
      this.startupCleanupPending = true;
    }
    if (this.maintenance) return Promise.resolve();
    if (!this.initialization) {
      const generation = this.generation;
      this.initialization = this.runTracked(async () => {
        console.log('[Scheduler] Initializing...');
        await this.scheduleBackup(this.startupBackupPending);
        if (!this.admits(generation)) return;
        await this.scheduleLogCleanup(generation);
        if (!this.admits(generation)) return;
        await this.completeStartupCleanup(generation);
      });
    }
    return this.initialization;
  }

  private static admits(generation: number, permit?: MaintenancePause): boolean {
    return (
      !this.shuttingDown &&
      generation === this.generation &&
      (permit ? this.maintenance === permit : this.maintenance === null)
    );
  }

  /** 同步关准入并交付owner；stop失败也不会失去显式重试/关闭能力。 */
  static requestMaintenancePause(): SchedulerMaintenanceHandle {
    if (this.shuttingDown) throw new Error('调度器已永久停止');
    if (this.maintenance) throw new Error('调度维护暂停已被占用');
    const pause: MaintenancePause = {
      ready: Promise.resolve(),
      phase: 'draining',
      attemptResources: new Set(),
      attemptCleanup: new Set(),
    };
    this.maintenance = pause;
    this.generation += 1;
    const currentState = (): SchedulerMaintenanceState =>
      this.shuttingDown ? 'closed' : pause.phase;
    const handle: SchedulerMaintenanceHandle = Object.freeze({
      get ready() {
        return pause.ready;
      },
      get state(): SchedulerMaintenanceState {
        return currentState();
      },
      retryStop: () => this.retryMaintenanceStop(pause),
      resume: () => this.resumeMaintenance(pause),
    });
    this.beginPauseAttempt(pause);
    return handle;
  }

  private static collectedFailure(errors: readonly unknown[]): unknown {
    const flattened = errors.flatMap((error) =>
      error instanceof SchedulerTaskControlError ? [...error.errors] : [error],
    );
    const unique = [...new Set(flattened)];
    return unique.length === 1 ? unique[0] : new SchedulerTaskControlError(unique);
  }

  private static beginPauseAttempt(pause: MaintenancePause): Promise<void> {
    pause.phase = 'draining';
    const stops: Promise<unknown>[] = [];
    for (const task of [this.backupTask, this.logCleanupTask]) {
      if (!task) continue;
      try {
        stops.push(Promise.resolve(task.stop()));
      } catch (error) {
        stops.push(Promise.reject(error));
      }
    }
    const scheduling = this.backupScheduling;
    const jobs = [...this.activeJobs];
    const ready = (async () => {
      const [stopped] = await Promise.all([
        Promise.allSettled(stops),
        Promise.allSettled([scheduling, ...jobs]),
      ]);
      const errors = stopped.flatMap((result) =>
        result.status === 'rejected' ? [result.reason] : [],
      );
      if (errors.length > 0) {
        const error = this.collectedFailure(errors);
        if (!this.shuttingDown && this.maintenance === pause) {
          pause.phase = 'pause-failed';
          pause.failure = error;
        }
        throw error;
      }
      if (!this.shuttingDown && this.maintenance === pause) {
        pause.failure = undefined;
        pause.phase = 'paused';
      }
    })();
    pause.ready = ready;
    return ready;
  }

  private static retryMaintenanceStop(pause: MaintenancePause): Promise<void> {
    if (this.shuttingDown) return Promise.reject(new Error('调度器已永久停止'));
    if (this.maintenance !== pause) return Promise.reject(new Error('调度维护owner已失效'));
    if (pause.phase === 'draining' || pause.phase === 'resuming') {
      return Promise.reject(new Error('调度维护控制尚未结算，不能重试'));
    }
    if (pause.phase !== 'pause-failed')
      return Promise.reject(new Error('仅允许暂停失败后显式重试'));
    this.generation += 1;
    return this.beginPauseAttempt(pause);
  }

  private static resumeMaintenance(pause: MaintenancePause): Promise<boolean> {
    if (this.shuttingDown) return Promise.resolve(false);
    if (pause.phase === 'resumed') return Promise.resolve(this.maintenance === null);
    if (this.maintenance !== pause) return Promise.reject(new Error('调度维护owner已失效'));
    if (pause.phase === 'resuming') return pause.resuming!;
    if (pause.phase === 'pause-failed') return Promise.reject(pause.failure);
    if (pause.phase !== 'paused') return Promise.reject(new Error('调度维护暂停尚未就绪'));
    pause.phase = 'resuming';
    pause.attemptResources = new Set();
    pause.attemptCleanup = new Set();
    const generation = ++this.generation;
    const control: Promise<boolean> = (async () => {
      try {
        await pause.ready;
        if (!this.admits(generation, pause)) return false;
        await this.cleanupAbandonedMaintenanceTasks();
        if (!this.admits(generation, pause)) return false;
        if (this.startupRequested || this.backupTask || this.logCleanupTask) {
          if (!(await this.scheduleBackup(this.startupBackupPending, pause))) return false;
          if (!this.admits(generation, pause)) return false;
          if (this.startupRequested || this.logCleanupTask) {
            if (!(await this.scheduleLogCleanup(generation, pause))) return false;
          }
          if (!this.admits(generation, pause)) return false;
          if (this.startupRequested) await this.completeStartupCleanup(generation, pause);
          if (!this.admits(generation, pause)) return false;
          try {
            await this.backupTask?.start();
            if (!this.admits(generation, pause)) return false;
            await this.logCleanupTask?.start();
            if (!this.admits(generation, pause)) return false;
          } catch (error) {
            const cleanup = await Promise.all(
              [...this.maintenanceTasks].map((task) => this.retireMaintenanceTask(task)),
            );
            throw new SchedulerResumeResourceFailure(
              this.collectedFailure([error, ...cleanup.flat()]),
            );
          }
        }
        this.maintenance = null;
        pause.phase = 'resumed';
        if (this.startupRequested && !this.initialization) this.initialization = Promise.resolve();
        return true;
      } catch (error) {
        if (error instanceof SchedulerResumeResourceFailure) {
          const remaining = [...pause.attemptResources].filter(
            (task) => !pause.attemptCleanup.has(task),
          );
          const cleanup = (
            await Promise.all(remaining.map((task) => this.retireMaintenanceTask(task)))
          ).flat();
          if (this.admits(generation, pause))
            this.backupStatus = { state: 'degraded', reason: '维护调度资源处理失败' };
          throw cleanup.length > 0
            ? this.collectedFailure([error.failure, ...cleanup])
            : error.failure;
        }
        if (this.admits(generation, pause)) {
          this.backupStatus = {
            state: 'degraded',
            reason: error instanceof Error ? error.message : '维护后调度恢复失败',
          };
        }
        return false;
      } finally {
        if (!this.shuttingDown && this.maintenance === pause && pause.phase === 'resuming')
          pause.phase = 'paused';
        // 当前owner的链才可释放全局控制记录，不能清掉后继owner。
        const completing = pause.resuming;
        pause.resuming = undefined;
        if (this.maintenanceControl === completing) this.maintenanceControl = undefined;
      }
    })();
    pause.resuming = control;
    this.maintenanceControl = control;
    return control;
  }

  /** 仅确认destroy完成才释放责任；未知失败仍留可寻址集合。 */
  private static async retireMaintenanceTask(
    task: ScheduledTask,
    priorStop?: Promise<unknown>,
  ): Promise<unknown[]> {
    this.maintenanceTasks.add(task);
    if (this.maintenance?.phase === 'resuming' && this.maintenance.attemptResources.has(task)) {
      this.maintenance.attemptCleanup.add(task);
    }
    const errors: unknown[] = [];
    let stopped = false;
    let destroyed = false;
    try {
      if (priorStop) await priorStop;
      else await task.stop();
      stopped = true;
    } catch (error) {
      errors.push(error);
    }
    try {
      if (typeof task.destroy === 'function') {
        await task.destroy();
        destroyed = true;
      } else destroyed = stopped;
    } catch (error) {
      errors.push(error);
    }
    if (destroyed) {
      this.maintenanceTasks.delete(task);
      if (this.backupTask === task) this.backupTask = null;
      if (this.logCleanupTask === task) this.logCleanupTask = null;
    }
    return errors;
  }

  private static async cleanupAbandonedMaintenanceTasks(): Promise<void> {
    const abandoned = [...this.maintenanceTasks].filter(
      (task) => task !== this.backupTask && task !== this.logCleanupTask,
    );
    const errors = (
      await Promise.all(abandoned.map((task) => this.retireMaintenanceTask(task)))
    ).flat();
    if (errors.length > 0) throw new SchedulerResumeResourceFailure(this.collectedFailure(errors));
  }

  private static async replaceMaintenanceTask(
    kind: 'backupTask' | 'logCleanupTask',
    draft: ScheduledTask,
    generation: number,
    permit: MaintenancePause,
  ): Promise<boolean> {
    this.maintenanceTasks.add(draft);
    permit.attemptResources.add(draft);
    const previous = this[kind];
    const errors = previous ? await this.retireMaintenanceTask(previous) : [];
    if (errors.length > 0 || !this.admits(generation, permit)) {
      errors.push(...(await this.retireMaintenanceTask(draft)));
      if (errors.length > 0)
        throw new SchedulerResumeResourceFailure(this.collectedFailure(errors));
      return false;
    }
    this[kind] = draft;
    return true;
  }

  private static async completeStartupCleanup(generation: number, permit?: MaintenancePause) {
    if (!this.startupCleanupPending || !this.admits(generation, permit)) return;
    this.startupCleanupPending = false;
    console.log('[Scheduler] Running initial log cleanup...');
    await this.runTracked(async () => {
      await cleanupOldLogs();
    }, permit);
  }

  /**
   * 停止调度器
   */
  static stop() {
    if (this.backupTask) {
      this.backupTask.stop();
      this.backupTask.destroy?.();
      this.backupTask = null;
      console.log('[Scheduler] Backup task stopped.');
    }
    if (this.logCleanupTask) {
      this.logCleanupTask.stop();
      this.logCleanupTask.destroy?.();
      this.logCleanupTask = null;
      console.log('[Scheduler] Log cleanup task stopped.');
    }
  }

  /** 永久关准入后，即使stop/destroy失败也先等真实工作，最后才保留原错。 */
  static shutdown(): Promise<void> {
    if (this.shutdownControl) return this.shutdownControl;
    this.shuttingDown = true;
    this.generation += 1;
    if (this.maintenance) this.maintenance.phase = 'closed';
    const scheduling = this.backupScheduling;
    const jobs = [...this.activeJobs];
    const ready = this.maintenance?.ready;
    const control = this.maintenanceControl;
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const stopping = new Promise<void>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    this.shutdownControl = stopping;
    const initiallyOwned = new Set([
      ...this.maintenanceTasks,
      ...[this.backupTask, this.logCleanupTask].filter(
        (task): task is ScheduledTask => task !== null,
      ),
    ]);
    const stopControls = new Map<ScheduledTask, Promise<unknown>>();
    for (const task of initiallyOwned) {
      this.maintenanceTasks.add(task);
      try {
        stopControls.set(task, Promise.resolve(task.stop()));
      } catch (error) {
        stopControls.set(task, Promise.reject(error));
      }
    }
    const stopped = Promise.allSettled([...stopControls.values()]);
    const closing = (async () => {
      const [, readyResult, controlResult, stopResults] = await Promise.all([
        Promise.allSettled([scheduling, ...jobs]),
        Promise.allSettled(ready ? [ready] : []),
        Promise.allSettled(control ? [control] : []),
        stopped,
      ]);
      const tasks = new Set([
        ...this.maintenanceTasks,
        ...[this.backupTask, this.logCleanupTask].filter(
          (task): task is ScheduledTask => task !== null,
        ),
      ]);
      const errors = (
        await Promise.all(
          [...tasks].map((task) => this.retireMaintenanceTask(task, stopControls.get(task))),
        )
      ).flat();
      for (const result of [...stopResults, ...readyResult, ...controlResult]) {
        if (result.status === 'rejected') errors.push(result.reason);
      }
      const unique = [...new Set(errors)];
      if (unique.length > 0) throw this.collectedFailure(unique);
    })();
    void closing.then(resolve, reject);
    return stopping;
  }

  private static runTracked(work: () => Promise<void>, permit?: MaintenancePause): Promise<void> {
    if (!this.admits(this.generation, permit)) return Promise.resolve();
    const job = work();
    this.activeJobs.add(job);
    void job.finally(() => this.activeJobs.delete(job)).catch(() => undefined);
    return job;
  }

  /**
   * 重启调度器
   */
  static async restart() {
    const generation = this.generation;
    if (!this.admits(generation)) return;
    await this.initialization;
    if (!this.admits(generation)) return;
    console.log('[Scheduler] Restarting...');
    this.stop();
    await this.scheduleBackup();
    if (!this.admits(generation)) return;
    await this.scheduleLogCleanup(generation);
  }

  /** 只安全切换备份任务；新配置无效时保留当前可用任务。 */
  static async reloadBackup(): Promise<boolean> {
    return this.scheduleBackup();
  }

  /**
   * 调度日志清理任务 - 每天凌晨3点执行
   */
  private static async scheduleLogCleanup(generation = this.generation, permit?: MaintenancePause) {
    if (!this.admits(generation, permit)) return false;
    if (this.logCleanupTask && !permit) return true;
    try {
      // 每天凌晨3点执行日志清理
      const cronExpression = '0 3 * * *';

      console.log(`[Scheduler] Scheduling log cleanup with expression: "${cronExpression}"`);

      const create = permit ? cron.createTask : cron.schedule;
      const task: ScheduledTask = create(cronExpression, () => {
        if (!this.admits(generation) || this.logCleanupTask !== task) return Promise.resolve();
        return this.runTracked(async () => {
          console.log('[Scheduler] Starting log cleanup...');
          try {
            const deletedCount = await cleanupOldLogs();
            console.log(`[Scheduler] Log cleanup completed. Deleted ${deletedCount} old logs.`);
          } catch (error) {
            console.error('[Scheduler] Log cleanup failed:', error);
          }
        });
      });
      if (permit) {
        if (!(await this.replaceMaintenanceTask('logCleanupTask', task, generation, permit)))
          return false;
      } else {
        this.logCleanupTask = task;
        this.logCleanupTask.start();
      }
      console.log('[Scheduler] Log cleanup task scheduled successfully.');
      return true;
    } catch (error) {
      if (error instanceof SchedulerResumeResourceFailure) throw error;
      if (permit) throw new SchedulerResumeResourceFailure(error);
      console.error('[Scheduler] Error scheduling log cleanup:', error);
      return false;
    }
  }

  /**
   * 调度备份任务
   */
  private static scheduleBackup(catchUp = false, permit?: MaintenancePause): Promise<boolean> {
    const generation = this.generation;
    if (!this.admits(generation, permit)) return Promise.resolve(false);
    const scheduled = this.backupScheduling.then(() =>
      this.configureBackup(catchUp, generation, permit),
    );
    this.backupScheduling = scheduled.catch(() => false);
    return scheduled;
  }

  /** 启动补备份与计划重排串行，查询历史期间不会先启动新的 cron。 */
  private static async configureBackup(
    catchUp: boolean,
    generation: number,
    permit?: MaintenancePause,
  ): Promise<boolean> {
    if (!this.admits(generation, permit)) return false;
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
      if (!this.admits(generation, permit)) return false;
      const parsed = parseStoredAutoBackupSettings(configs);
      if (!parsed.ok) {
        if (catchUp && !permit) this.startupBackupPending = false;
        this.backupStatus = { state: 'degraded', reason: parsed.reason };
        console.error(
          `[Scheduler] Invalid auto backup settings; keeping existing task: ${parsed.reason}`,
        );
        return false;
      }
      const settings = parsed.value;

      if (!settings.enabled) {
        if (catchUp) this.startupBackupPending = false;
        if (permit && this.backupTask) {
          const errors = await this.retireMaintenanceTask(this.backupTask);
          if (errors.length > 0)
            throw new SchedulerResumeResourceFailure(this.collectedFailure(errors));
          if (!this.admits(generation, permit)) return false;
        } else {
          this.backupTask?.stop();
          this.backupTask?.destroy?.();
          this.backupTask = null;
        }
        this.backupStatus = { state: 'disabled' };
        console.log('[Scheduler] Auto backup is disabled.');
        return true;
      }
      const cronExpression = toAutoBackupCron(settings);

      if (cron.validate(cronExpression)) {
        let catchUpError: string | undefined;
        if (catchUp) {
          try {
            const lastSuccess = await BackupLog.findOne({
              where: { status: 'success', dataScope: 'full', format: 'json' },
              attributes: ['createdAt'],
              order: [['createdAt', 'DESC']],
            });
            if (!this.admits(generation, permit)) return false;
            this.startupBackupPending = false;
            if (isStartupBackupDue(settings, lastSuccess?.createdAt, new Date())) {
              console.log('[Scheduler] Catching up overdue startup backup...');
              catchUpError = await this.runBackup(settings, permit);
            }
          } catch (error) {
            if (!this.admits(generation, permit)) return false;
            this.startupBackupPending = false;
            catchUpError = error instanceof Error ? error.message : '启动补备份检查失败';
            console.error('[Scheduler] Startup backup check failed:', error);
          }
        }
        if (!this.admits(generation, permit)) return false;
        console.log(`[Scheduler] Scheduling auto backup with expression: "${cronExpression}"`);

        const create = permit ? cron.createTask : cron.schedule;
        let nextTask: ScheduledTask;
        try {
          nextTask = create(
            cronExpression,
            () => {
              if (!this.admits(generation) || this.backupTask !== nextTask)
                return Promise.resolve();
              return this.runBackup(settings).then(() => undefined);
            },
            { timezone: AUTO_BACKUP_TIMEZONE },
          );
        } catch (error) {
          if (permit) throw new SchedulerResumeResourceFailure(error);
          throw error;
        }
        if (permit) {
          if (!(await this.replaceMaintenanceTask('backupTask', nextTask, generation, permit)))
            return false;
        } else {
          nextTask.start();
          const previousTask = this.backupTask;
          this.backupTask = nextTask;
          previousTask?.stop();
          previousTask?.destroy?.();
        }
        this.backupStatus = catchUpError
          ? { state: 'degraded', cronExpression, reason: `启动补备份失败：${catchUpError}` }
          : { state: 'scheduled', cronExpression };
        return true;
      } else {
        if (catchUp && !permit) this.startupBackupPending = false;
        this.backupStatus = {
          state: 'degraded',
          reason: `Invalid cron expression: ${cronExpression}`,
        };
        console.error(`[Scheduler] Invalid cron expression: ${cronExpression}`);
        return false;
      }
    } catch (error) {
      if (error instanceof SchedulerResumeResourceFailure) throw error;
      if (!this.admits(generation, permit)) return false;
      if (catchUp && !permit) this.startupBackupPending = false;
      this.backupStatus = {
        state: 'degraded',
        reason: error instanceof Error ? error.message : '自动备份调度失败',
      };
      console.error('[Scheduler] Error scheduling backup:', error);
      return false;
    }
  }

  private static runBackup(
    settings: ValidAutoBackupSettings,
    permit?: MaintenancePause,
  ): Promise<string | undefined> {
    let failure: string | undefined;
    return this.runTracked(async () => {
      if (this.backupRunning) {
        console.warn('[Scheduler] Previous backup is still running; skipping overlapping run.');
        return;
      }
      this.backupRunning = true;
      console.log('[Scheduler] Starting auto backup...');
      try {
        await BackupService.createBackup('full', 'json');
        console.log('[Scheduler] Auto backup completed successfully.');
        if (settings.retention > 0) await BackupService.cleanOldBackups(settings.retention);
        const cronExpression = toAutoBackupCron(settings);
        if (this.backupStatus.cronExpression === cronExpression) {
          this.backupStatus = { state: 'scheduled', cronExpression };
        }
      } catch (error) {
        failure = error instanceof Error ? error.message : '自动备份失败';
        console.error('[Scheduler] Auto backup failed:', error);
      } finally {
        this.backupRunning = false;
      }
    }, permit).then(() => failure);
  }
}
