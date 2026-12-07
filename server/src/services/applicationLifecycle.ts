import type { RequestHandler } from 'express';
import type { Server } from 'node:http';
import { performance } from 'node:perf_hooks';
import { types } from 'node:util';
import type { Request } from 'express';

interface LifecycleDependencies {
  server: Server;
  timeoutMs?: number;
  stopScheduledWork(): Promise<void>;
  /** 调度器未确认终态时禁止关库，仍等待其它已受理工作。 */
  requireScheduledWorkCompletion?: true;
  closeDatabase(): Promise<void>;
  /** 只等待明确登记的额外HTTP工作；缺省时沿用原生命周期。 */
  waitForAdditionalHttpWork?(): Promise<void>;
  /** 仅由已覆盖该请求全部异步工作的可信账本提供；缺省仍拒绝用断连确认排空。 */
  waitForAbortedRequestWork?(request: Request): Promise<void>;
  report(event: string, detail?: Record<string, unknown>): void;
}

export class ApplicationLifecycle {
  private phase: 'starting' | 'running' | 'draining' | 'stopped' = 'starting';
  private requests = 0;
  private waiters = new Set<() => void>();
  private startup: Promise<unknown> = Promise.resolve();
  private stopping?: Promise<number>;
  private exitCode = 0;

  constructor(private readonly dependencies: LifecycleDependencies) {}

  get state() {
    return this.phase;
  }

  readonly middleware: RequestHandler = (req, res, next) => {
    if (this.phase === 'draining' || this.phase === 'stopped') {
      res.setHeader('Connection', 'close');
      res.status(503).json({
        ready: false,
        status: 'draining',
        code: 'SERVER_SHUTTING_DOWN',
        message: '服务正在停止，请稍后重试',
      });
      return;
    }
    this.requests += 1;
    let completed = false;
    // 客户端关闭连接不代表处理中的事务已经结束，不能据此提前关闭连接池。
    const finish = () => {
      if (completed) return;
      completed = true;
      this.requests -= 1;
      if (this.requests === 0) {
        this.waiters.forEach((resolve) => resolve());
        this.waiters.clear();
      }
    };
    res.once('finish', finish);
    const waitForWork = this.dependencies.waitForAbortedRequestWork;
    if (waitForWork) {
      res.once('close', () => {
        if (completed) return;
        try {
          const work = Reflect.apply(waitForWork, this.dependencies, [req]);
          if (!types.isPromise(work)) return;
          // 断连只启动证明等待，实际请求账本结清才释放计数。拒绝或未知均继续阻止关库。
          void work.then(finish, () => {});
        } catch {
          /* 证明不可用时保持未完成，由原截止时间报告失败。 */
        }
      });
    }
    next();
  };

  trackStartup(startup: Promise<unknown>): void {
    this.startup = startup;
  }

  markRunning(): boolean {
    if (this.phase !== 'starting') return false;
    this.phase = 'running';
    return true;
  }

  shutdown(reason: string, exitCode = 0): Promise<number> {
    this.exitCode = Math.max(this.exitCode, exitCode);
    if (this.stopping) return this.stopping;
    this.phase = 'draining';
    this.dependencies.report('shutdown_started', { reason, activeRequests: this.requests });
    this.stopping = this.drain();
    return this.stopping;
  }

  private async drain(): Promise<number> {
    const dependencies = this.dependencies;
    const waitForAdditionalHttpWork = dependencies.waitForAdditionalHttpWork;
    const drainDeadline =
      waitForAdditionalHttpWork !== undefined || dependencies.requireScheduledWorkCompletion
        ? performance.now() + (dependencies.timeoutMs ?? 25000)
        : undefined;
    let deadlineExpired = false;
    const pastDeadline = () =>
      deadlineExpired || (drainDeadline !== undefined && performance.now() >= drainDeadline);
    const serverClosed = new Promise<void>((resolve) => dependencies.server.close(() => resolve()));
    dependencies.server.closeIdleConnections();
    const requestsFinished =
      this.requests === 0
        ? Promise.resolve()
        : new Promise<void>((resolve) => this.waiters.add(resolve));
    const cleanup = async (stage: string, action: () => Promise<unknown>) => {
      try {
        await action();
        return true;
      } catch (error) {
        this.exitCode = 1;
        dependencies.report('shutdown_cleanup_failed', {
          stage,
          error: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    };
    const work = async () => {
      const [, scheduledWorkCompleted] = await Promise.all([
        cleanup('startup', () => this.startup),
        cleanup('scheduled-work', () => dependencies.stopScheduledWork()),
        requestsFinished,
      ]);
      // 停机开始时繁忙的 keep-alive 连接此时才转为空闲，需再次收口。
      dependencies.server.closeIdleConnections();
      await serverClosed;
      if (waitForAdditionalHttpWork !== undefined) {
        const failAdditional = (reason: 'deadline' | 'rejected') => {
          this.exitCode = 1;
          dependencies.report('shutdown_cleanup_failed', {
            stage: 'additional-http-work',
            reason,
            error: 'HTTP工作完成未确认',
          });
          return 1;
        };
        // 同一次drain的单调总截止；timer尚未派发也不能跨期限开始或继续关库。
        if (pastDeadline()) return failAdditional('deadline');
        try {
          await Reflect.apply(waitForAdditionalHttpWork, dependencies, []);
        } catch {
          // 新等待失败不授予排空权；不复述任意parser/owner原错误或继续关闭数据库。
          return failAdditional('rejected');
        }
        if (pastDeadline()) return failAdditional('deadline');
      }
      if (
        dependencies.requireScheduledWorkCompletion &&
        (!scheduledWorkCompleted || pastDeadline())
      )
        return 1;
      await cleanup('database', () => dependencies.closeDatabase());
      return this.exitCode;
    };
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<number>((resolve) => {
      timer = setTimeout(
        () => {
          deadlineExpired = true;
          dependencies.report('shutdown_timeout', { activeRequests: this.requests });
          dependencies.server.closeAllConnections();
          resolve(1);
        },
        drainDeadline === undefined
          ? (dependencies.timeoutMs ?? 25000)
          : Math.max(0, drainDeadline - performance.now()),
      );
    });
    try {
      const result = await Promise.race([work(), timedOut]);
      this.phase = 'stopped';
      dependencies.report('shutdown_finished', { exitCode: result });
      return result;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
