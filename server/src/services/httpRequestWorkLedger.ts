import type { ReadStream } from 'node:fs';
import { types } from 'node:util';
import type { NextFunction, Request } from 'express';
import { ExpressDispatchHandoff } from './expressDispatchHandoff';

type WorkKind = 'handler' | 'promise' | 'dispatch' | 'callback' | 'stream';
type RuntimeHandler = (...args: unknown[]) => unknown;
const intrinsicPromiseThen = Promise.prototype.then;
const intrinsicFunctionToString = Function.prototype.toString;
const localAsyncFunctionPrototype = Object.getPrototypeOf(async () => undefined);

/**
 * 只登记已经开始、能由真实完成信号结算的工作；不监听响应finish/close，
 * 不推断opaque callback完成，也不管理HTTP/维护准入或25秒停机期限。
 */
export class HttpRequestWorkLedger {
  private active = 0;
  private readonly waiters = new Set<() => void>();
  private readonly streams = new WeakSet<ReadStream>();

  constructor(private readonly parent?: HttpRequestWorkLedger) {}

  get activeWorkCount(): number {
    return this.active;
  }

  /** 异步callback必须在调度之前取得租约，回调及派生清理登记后才释放。 */
  begin(kind: WorkKind): () => void {
    const finishParent = this.parent?.begin(kind);
    this.active += 1;
    let completed = false;
    return () => {
      if (completed) return;
      completed = true;
      this.active -= 1;
      if (this.active === 0) {
        const waiting = [...this.waiters];
        this.waiters.clear();
        for (const resolve of waiting) resolve();
      }
      finishParent?.();
    };
  }

  /** 等待设施不登记自身；调用方不得把此Promise当本账本的leaf返回值再观察。 */
  whenIdle(): Promise<void> {
    return this.active === 0
      ? Promise.resolve()
      : new Promise<void>((resolve) => this.waiters.add(resolve));
  }

  /** 仅用于本请求自有流，必须在pipe/等待之前登记；清理仍由原流所有者负责。 */
  observeReadStreamClose(stream: ReadStream): void {
    if (this.streams.has(stream)) return;
    this.streams.add(stream);
    // 已经实际关闭的流没有新工作；destroyed/end/error都不授予完成权。
    if (stream.closed) return;
    const finish = this.begin('stream');
    stream.once('close', finish);
    // 不destroy、不增加吞error监听，也不把response/sendFile回调当作fd关闭。
  }
}

/**
 * 独立leaf观察组件，仅自动观察真正async leaf的fresh返回Promise，尚未挂正式应用。
 * 自动路径要求返回Promise未被外部钩子提前接管；有此类插桩时须旁路并用显式租约。
 * 非async返回Promise/thenable与opaque callback都须owner事前显式租约。基础设施须明确排除；
 * 未登记请求原样透传，不把等待自身账本的租约设施当作普通leaf。
 */
export class ExpressRequestWorkObserver {
  private readonly handoff: ExpressDispatchHandoff;
  private readonly observedNext = new WeakSet<RuntimeHandler>();

  constructor(private readonly getLedger: (req: Request) => HttpRequestWorkLedger | undefined) {
    this.handoff = new ExpressDispatchHandoff(
      (req) => this.getLedger(req)?.begin('dispatch') ?? (() => {}),
    );
  }

  runRoot(req: Request, dispatch: (out: RuntimeHandler) => unknown, out: RuntimeHandler): unknown {
    return this.handoff.runRoot(req, dispatch, out);
  }

  captureNativeTerminal(req: Request): (() => void) | undefined {
    return this.handoff.captureNativeTerminal(req);
  }

  private wrapNext(req: Request, next: RuntimeHandler): RuntimeHandler {
    const observed = this.handoff.wrapNext(req, next);
    this.observedNext.add(observed);
    return observed;
  }

  /** Express初始化可能已把本观察器的next写入req；复用原身份以免产生双派发。 */
  wrapCallbackDispatch(req: Request, next: NextFunction): NextFunction {
    if (this.getLedger(req) === undefined || typeof next !== 'function') return next;
    const original = next as RuntimeHandler;
    if (this.observedNext.has(original)) return next;
    return this.wrapNext(req, original) as NextFunction;
  }

  invokeLeaf(
    handler: RuntimeHandler,
    receiver: unknown,
    input: readonly unknown[],
    requestIndex: number,
    nextIndex: number,
  ): unknown {
    const req = input[requestIndex] as Request;
    const ledger = this.getLedger(req);
    if (!ledger) return Reflect.apply(handler, receiver, input);
    const finishInvocation = ledger.begin('handler');
    try {
      // 先有本层工作，再结算进入它的dispatch，避免交接空窗。
      this.handoff.enterLeaf(req);
      const args = [...input];
      const next = args[nextIndex];
      if (typeof next !== 'function') throw new Error('HTTP处理器缺少next回调');
      args[nextIndex] = this.wrapNext(req, next as RuntimeHandler);
      // 只有真正async调用才保证返回本次全新Promise。非async可能返回owner已经catch
      // 的共享Promise，另建镜像会反制造fatal，必须原样交回并由owner显式租约覆盖。
      // Proxy apply可返回共享p；bound/cross-realm也保守要求owner显式租约。
      const nativeAsync =
        !types.isProxy(handler) &&
        types.isAsyncFunction(handler) &&
        Object.getPrototypeOf(handler) === localAsyncFunctionPrototype &&
        /^async(?:\s|\()/.test(Reflect.apply(intrinsicFunctionToString, handler, []));
      const result = Reflect.apply(handler, receiver, args);
      if (nativeAsync && types.isPromise(result)) {
        const observed = this.observeFreshAsyncResult(result, ledger);
        finishInvocation();
        return observed;
      }
      finishInvocation();
      return result;
    } catch (error) {
      this.handoff.prepareSynchronousThrow(req);
      finishInvocation();
      // 原Layer独自负责同步错误转发，不额外next或屏蔽abort后的错误层。
      throw error;
    }
  }
  private observeFreshAsyncResult(
    promise: Promise<unknown>,
    ledger: HttpRequestWorkLedger,
  ): Promise<unknown> {
    const finish = ledger.begin('promise');
    // ECMAScript真正async调用每次fresh；本私有方法每次invoke只到达一次。
    // 无公开任意Promise入口，也无同p重复观察路径，因此不加多余WeakMap缓存。
    return Reflect.apply(intrinsicPromiseThen, promise, [
      (value: unknown) => {
        finish();
        return value;
      },
      (error: unknown) => {
        // 只给原unhandledRejection渠道一次事件机会，不主动标fatal/exitCode；
        // 上游明确catch本次返回链时继续保持handled。
        setImmediate(finish);
        throw error;
      },
    ]) as Promise<unknown>;
  }
}
