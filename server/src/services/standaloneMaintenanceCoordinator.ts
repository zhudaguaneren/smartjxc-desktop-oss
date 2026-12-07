import { performance } from 'node:perf_hooks';
import { types } from 'node:util';
import type { SchedulerMaintenanceHandle } from './scheduler';
import {
  MaintenanceUnavailableError,
  StandaloneMaintenanceGate,
} from './standaloneMaintenanceGate';

type PauseOwner = Pick<SchedulerMaintenanceHandle, 'ready' | 'state' | 'resume'>;
type MaintenanceScheduler = { requestMaintenancePause(): PauseOwner };

/** 仅由可信服务报告已确认的结果。拒绝结果须有无写入或已回滚的证据。 */
export type ConfirmedMaintenanceOutcome<T> =
  | Readonly<{ kind: 'completed'; value: T }>
  | Readonly<{ kind: 'rejected'; error: unknown }>;

type SchedulerContinuation =
  | Readonly<{ kind: 'resumed' }>
  | Readonly<{ kind: 'skipped-closed' }>
  | Readonly<{ kind: 'failed'; error: unknown }>;

export type MaintenanceExecution<T> = Readonly<{
  work: ConfirmedMaintenanceOutcome<T>;
  scheduler: SchedulerContinuation;
}>;

function isConfirmedOutcome(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || types.isProxy(value)) return false;
  const kind = Object.getOwnPropertyDescriptor(value, 'kind');
  if (!kind || !Object.prototype.hasOwnProperty.call(kind, 'value')) return false;

  let key: 'value' | 'error';
  if (kind.value === 'completed') key = 'value';
  else if (kind.value === 'rejected') key = 'error';
  else return false;

  const payload = Object.getOwnPropertyDescriptor(value, key);
  return payload !== undefined && Object.prototype.hasOwnProperty.call(payload, 'value');
}

/** 合用请求准入 gate 和真实调度 owner。停机方须等待此独占调用的实际 Promise。 */
export class StandaloneMaintenanceCoordinator {
  constructor(
    private readonly gate: StandaloneMaintenanceGate,
    private readonly scheduler: MaintenanceScheduler,
  ) {}

  get state() {
    return this.gate.state;
  }

  runShared<T>(work: () => Promise<T>): Promise<T> {
    return this.gate.runShared(work);
  }

  close(): void {
    this.gate.close();
  }

  runExclusive<T>(
    work: () => Promise<ConfirmedMaintenanceOutcome<T>>,
    options: { timeoutMs: number; signal?: AbortSignal },
  ): Promise<MaintenanceExecution<T>> {
    const { timeoutMs, signal } = options;
    const deadline = performance.now() + timeoutMs;
    return this.gate.runExclusive(
      async () => {
        const beforePause = this.admissionError(deadline, signal);
        if (beforePause) throw beforePause;

        let pause: PauseOwner;
        let resume: PauseOwner['resume'];
        try {
          pause = this.scheduler.requestMaintenancePause();
          // 已取得 owner 时须等真实暂停结算，再检查能否恢复或执行工作。
          const ready = pause.ready;
          if (!types.isPromise(ready)) throw new TypeError('调度暂停缺少实际Promise');
          await ready;
          if (pause.state !== 'paused') {
            throw new MaintenanceUnavailableError('LOCAL_MAINTENANCE_CLOSED');
          }
          resume = pause.resume;
          if (typeof resume !== 'function') throw new TypeError('调度暂停句柄缺少恢复方法');
        } catch (error) {
          this.close();
          throw error;
        }

        const refused = this.admissionError(deadline, signal);
        if (refused) {
          await this.continueScheduler(pause, resume);
          throw refused;
        }

        let result: ConfirmedMaintenanceOutcome<T>;
        try {
          result = await work();
          if (!isConfirmedOutcome(result)) {
            throw new TypeError('维护服务未报告已确认的工作结果');
          }
        } catch (error) {
          // 裸异常可能代表提交或回滚未知。保持拒新并交还原异常。
          this.close();
          throw error;
        }

        return { work: result, scheduler: await this.continueScheduler(pause, resume) };
      },
      { timeoutMs, signal },
    );
  }

  private admissionError(
    deadline: number,
    signal?: AbortSignal,
  ): MaintenanceUnavailableError | undefined {
    if (this.state === 'closed') return new MaintenanceUnavailableError('LOCAL_MAINTENANCE_CLOSED');
    if (signal?.aborted) return new MaintenanceUnavailableError('LOCAL_MAINTENANCE_CANCELLED');
    if (performance.now() >= deadline)
      return new MaintenanceUnavailableError('LOCAL_MAINTENANCE_TIMEOUT');
    return undefined;
  }

  private async continueScheduler(
    pause: PauseOwner,
    resume: PauseOwner['resume'],
  ): Promise<SchedulerContinuation> {
    if (this.state === 'closed') return { kind: 'skipped-closed' };
    try {
      if (pause.state === 'closed') {
        this.close();
        return { kind: 'skipped-closed' };
      }
      const resumed = Reflect.apply(resume, pause, []);
      if (!types.isPromise(resumed) || (await resumed) !== true || pause.state !== 'resumed') {
        throw new Error('调度恢复结果未确认');
      }
      return { kind: 'resumed' };
    } catch (error) {
      this.close();
      return { kind: 'failed', error };
    }
  }
}
