import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request } from 'express';

type RuntimeHandler = (...args: unknown[]) => unknown;
type DispatchContext = { request: Request; finish?: () => void };

/**
 * 只跟踪已经调用next、尚未进入下一leaf或最终root-out的Express4派发。
 * 调用方须先登记leaf实际Promise/显式callback工作，再enterLeaf；本组件不判断业务完成，
 * 不监听finish/close，不把任意opaque callback当作已完成，也不改变next/error准入。
 */
export class ExpressDispatchHandoff {
  private readonly contexts = new AsyncLocalStorage<DispatchContext>();

  constructor(private readonly beginDispatch: (req: Request) => () => void) {}

  /** 只包root router.handle，不给router本身登记需要等自身out的工作租约。 */
  runRoot(req: Request, dispatch: (out: RuntimeHandler) => unknown, out: RuntimeHandler): unknown {
    const contexts = this.contexts;
    const finishCurrent = () => this.finishCurrent(req);
    const observedOut: RuntimeHandler = function (this: unknown, ...args: unknown[]) {
      try {
        return Reflect.apply(out, this, args);
      } finally {
        finishCurrent();
      }
    };
    return contexts.run({ request: req }, () => {
      try {
        return dispatch(observedOut);
      } catch (error) {
        finishCurrent();
        throw error;
      }
    });
  }

  /** 必须在当前leaf工作登记之后调用；转交租约不会在两层之间制造零工作窗口。 */
  enterLeaf(req: Request): void {
    this.finishCurrent(req);
  }

  /** 只归还捕获的真实原生终点交接；调用者须先确认原终点成功返回。 */
  captureNativeTerminal(req: Request): (() => void) | undefined {
    const context = this.contexts.getStore();
    if (!context || context.request !== req || !context.finish) return undefined;
    const finish = context.finish;
    return () => {
      if (this.contexts.getStore() !== context || context.finish !== finish) return;
      context.finish = undefined;
      finish();
    };
  }

  /** 每次调用各有租约；不去重，不改参数/this/返回值，也不接管错误转发。 */
  wrapNext(req: Request, next: RuntimeHandler): RuntimeHandler {
    const contexts = this.contexts;
    const beginDispatch = this.beginDispatch;
    return function (this: unknown, ...args: unknown[]) {
      const context: DispatchContext = { request: req, finish: beginDispatch(req) };
      return contexts.run(context, () => {
        try {
          return Reflect.apply(next, this, args);
        } catch (error) {
          const finish = context.finish;
          context.finish = undefined;
          finish?.();
          throw error;
        }
      });
    };
  }

  /**
   * leaf同步throw仍由原Layer catch后调用原next(err)。为那次未包裹的next预留交接，
   * 即使Express因同步深度转到setImmediate，也须等下一leaf/最终out才结算。
   */
  prepareSynchronousThrow(req: Request): boolean {
    const context = this.contexts.getStore();
    // 适配器必须先runRoot；错误上下文只表示未登记，不能换掉业务原始异常。
    if (!context || context.request !== req) return false;
    context.finish ??= this.beginDispatch(req);
    return true;
  }

  private finishCurrent(req: Request): void {
    const context = this.contexts.getStore();
    if (!context || context.request !== req) return;
    const finish = context.finish;
    context.finish = undefined;
    finish?.();
  }
}
