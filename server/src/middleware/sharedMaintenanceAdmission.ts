import type { RequestHandler, Response } from 'express';
import { ownsRequestWorkLedger } from '../services/express4RequestWorkAdapter';
import type { HttpRequestWorkDomains } from '../services/httpRequestWorkDomains';
import type { HttpRequestWorkLedger } from '../services/httpRequestWorkLedger';
import type { StandaloneMaintenanceCoordinator } from '../services/standaloneMaintenanceCoordinator';

type RefusalCode =
  | 'LOCAL_MAINTENANCE_BUSY'
  | 'LOCAL_MAINTENANCE_CLOSED'
  | 'LOCAL_MAINTENANCE_WORK_UNCONFIRMED';

function refuse(response: Response, code: RefusalCode): void {
  response.setHeader('Cache-Control', 'no-store');
  response.status(503).json({ success: false, code, message: '本机维护暂不可用，请稍后重试' });
}

/** 由可信入口放在已观察的普通业务链上，先于解析及业务。守卫不等待自身账本。 */
export function createSharedMaintenanceAdmission(
  domains: HttpRequestWorkDomains,
  coordinator: StandaloneMaintenanceCoordinator,
): RequestHandler {
  return (req, res, next) => {
    const state = coordinator.state;
    if (state !== 'open') {
      refuse(res, state === 'closed' ? 'LOCAL_MAINTENANCE_CLOSED' : 'LOCAL_MAINTENANCE_BUSY');
      return;
    }

    let ledger: HttpRequestWorkLedger;
    try {
      ledger = domains.requireLedger(req);
    } catch {
      refuse(res, 'LOCAL_MAINTENANCE_WORK_UNCONFIRMED');
      return;
    }
    if (!ownsRequestWorkLedger(req, ledger) || ledger.activeWorkCount === 0) {
      refuse(res, 'LOCAL_MAINTENANCE_WORK_UNCONFIRMED');
      return;
    }

    let admitted = false;
    const waiting = coordinator.runShared(async () => {
      try {
        // gate 在首个await之前受理。守卫此时已有实际leaf，后续派发继续占同一子账本。
        const idle = ledger.whenIdle();
        admitted = true;
        await idle;
      } catch (error) {
        // 先封准入，再让shared回调拒绝，不能先唤醒等待排空的独占。
        coordinator.close();
        throw error;
      }
    });
    void waiting.catch(() => undefined);
    if (!admitted) {
      coordinator.close();
      refuse(res, 'LOCAL_MAINTENANCE_WORK_UNCONFIRMED');
      return;
    }
    next();
  };
}
