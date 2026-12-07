import { performance } from 'node:perf_hooks';

type MaintenanceState = 'open' | 'draining' | 'exclusive' | 'closed';
type UnavailableCode =
  | 'LOCAL_MAINTENANCE_BUSY'
  | 'LOCAL_MAINTENANCE_TIMEOUT'
  | 'LOCAL_MAINTENANCE_CANCELLED'
  | 'LOCAL_MAINTENANCE_CLOSED';

export class MaintenanceUnavailableError extends Error {
  readonly status = 503;

  constructor(readonly code: UnavailableCode) {
    super('本机维护暂不可用，请稍后重试');
    this.name = 'MaintenanceUnavailableError';
  }
}

/** 等待已准入工作真正完成；连接关闭、等待超时均不等于工作已经停止。 */
export class StandaloneMaintenanceGate {
  private phase: MaintenanceState = 'open';
  private active = 0;
  private waiters = new Set<(error?: MaintenanceUnavailableError) => void>();

  get state(): MaintenanceState {
    return this.phase;
  }

  async runShared<T>(work: () => Promise<T>): Promise<T> {
    if (this.phase !== 'open') {
      throw new MaintenanceUnavailableError(
        this.phase === 'closed' ? 'LOCAL_MAINTENANCE_CLOSED' : 'LOCAL_MAINTENANCE_BUSY',
      );
    }
    this.active += 1;
    try {
      return await work();
    } finally {
      this.active -= 1;
      if (this.active === 0) this.waiters.forEach((settle) => settle());
    }
  }

  async runExclusive<T>(
    work: () => Promise<T>,
    options: { timeoutMs: number; signal?: AbortSignal },
  ): Promise<T> {
    if (
      !Number.isSafeInteger(options.timeoutMs) ||
      options.timeoutMs < 1 ||
      options.timeoutMs > 60000
    ) {
      throw new RangeError('维护等待时限不正确');
    }
    if (this.phase !== 'open') {
      throw new MaintenanceUnavailableError(
        this.phase === 'closed' ? 'LOCAL_MAINTENANCE_CLOSED' : 'LOCAL_MAINTENANCE_BUSY',
      );
    }
    // 在第一次await前关闭准入，避免排空期间插入新的写工作。
    const deadline = performance.now() + options.timeoutMs;
    this.phase = 'draining';
    try {
      await this.waitForIdle(deadline, options.signal);
      if (this.state === 'closed')
        throw new MaintenanceUnavailableError('LOCAL_MAINTENANCE_CLOSED');
      if (options.signal?.aborted)
        throw new MaintenanceUnavailableError('LOCAL_MAINTENANCE_CANCELLED');
      // 微任务可能先于已到期timer执行，开始维护前仍须核对单调截止点。
      if (performance.now() >= deadline) {
        throw new MaintenanceUnavailableError('LOCAL_MAINTENANCE_TIMEOUT');
      }
      this.phase = 'exclusive';
      return await work();
    } finally {
      if (this.state !== 'closed') this.phase = 'open';
    }
  }

  /** 不取消正在执行的回调；调用者仍须等待其Promise完成后再关闭数据库。 */
  close(): void {
    this.phase = 'closed';
    this.waiters.forEach((settle) =>
      settle(new MaintenanceUnavailableError('LOCAL_MAINTENANCE_CLOSED')),
    );
  }

  private waitForIdle(deadline: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const settle = (error?: MaintenanceUnavailableError) => {
        if (settled) return;
        settled = true;
        this.waiters.delete(settle);
        if (timer) clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => settle(new MaintenanceUnavailableError('LOCAL_MAINTENANCE_CANCELLED'));
      const timer = setTimeout(
        () => settle(new MaintenanceUnavailableError('LOCAL_MAINTENANCE_TIMEOUT')),
        Math.max(0, deadline - performance.now()),
      );
      this.waiters.add(settle);
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) cancel();
      else if (this.active === 0) settle();
    });
  }
}
