import type { IncomingMessage } from 'node:http';
import { HttpRequestWorkLedger } from './httpRequestWorkLedger';

/** 一个受信根请求只建立一个独立账本，真实工作同步归入全局停机账本。 */
export class HttpRequestWorkDomains {
  private readonly ledgers = new WeakMap<IncomingMessage, HttpRequestWorkLedger>();

  constructor(private readonly global: HttpRequestWorkLedger) {}

  register(request: IncomingMessage): HttpRequestWorkLedger {
    if (this.ledgers.has(request)) throw new Error('HTTP请求工作账本已经登记');
    const ledger = new HttpRequestWorkLedger(this.global);
    this.ledgers.set(request, ledger);
    return ledger;
  }

  requireLedger(request: IncomingMessage): HttpRequestWorkLedger {
    const ledger = this.ledgers.get(request);
    if (!ledger) throw new Error('HTTP请求工作账本未登记');
    return ledger;
  }
}
