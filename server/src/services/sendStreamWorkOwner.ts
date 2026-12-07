import { EventEmitter } from 'node:events';
import { ReadStream } from 'node:fs';
import { types } from 'node:util';

type Method = (this: unknown, ...args: unknown[]) => unknown;
type MethodName = 'pipe' | 'send' | 'error' | 'redirect' | 'emit';
export type SendStreamWorkOwner = (
  kind: 'operation' | 'read-stream' | 'unsupported-stream',
) => () => void;
const observedSenders = new WeakSet<object>();
const methodNames: readonly MethodName[] = ['pipe', 'send', 'error', 'redirect', 'emit'];
const intrinsicAddListener = EventEmitter.prototype.addListener;
const localReadStreamPrototype = ReadStream.prototype;
const localObjectPrototype = Object.prototype;

function resolveMethod(target: object, name: MethodName): Method {
  let current: object | null = target;
  while (current) {
    if (types.isProxy(current)) throw new TypeError('SendStream方法合同不支持Proxy原型');
    const descriptor = Object.getOwnPropertyDescriptor(current, name);
    if (descriptor) {
      if (
        !('value' in descriptor) ||
        typeof descriptor.value !== 'function' ||
        types.isProxy(descriptor.value)
      ) {
        throw new TypeError('SendStream方法合同仅支持可信data方法');
      }
      return descriptor.value as Method;
    }
    current = Object.getPrototypeOf(current) as object | null;
  }
  throw new TypeError('SendStream方法合同不完整');
}

/**
 * 仅接受调用方已核对的send 0.19.2全新实例和未改写的默认native fs工厂；
 * 原型链检查只过滤不支持形态，不能代替调用方对真实工厂/资源来源的保证。
 * 不导入或制造传递依赖的SendStream。
 * 实例只允许一次pipe，之后不再外部调用send/error/redirect或改写方法；不支持并发发送。
 * owner及其finish必须同步且不抛错。原listener派生的异步工作须由原owner显式持有；
 * 本组件不观察listener返回Promise、不替代正式HTTP准入，也不负责destroy或错误兜底。
 * 已分配的未知流或close登记失败不新throw：保留未结算租约等待受控进程退出，
 * 不把观察失败改成原库的新异常，也不把未知资源假装为已经空闲。
 */
export function observeTrustedSendStreamWork<T extends object>(
  sender: T,
  owner: SendStreamWorkOwner,
): T {
  if (types.isProxy(sender)) throw new TypeError('仅支持尚未pipe的可信新建实例');
  if (observedSenders.has(sender)) throw new TypeError('SendStream已安装工作观察器');
  if (!Object.isExtensible(sender) || Object.prototype.hasOwnProperty.call(sender, 'res')) {
    throw new TypeError('仅支持尚未pipe的可信新建实例');
  }
  if (typeof owner !== 'function' || types.isProxy(owner))
    throw new TypeError('SendStream缺少可信工作owner');
  // 先完整核对描述符，拒绝时不触发getter、不留下部分安装。
  const originals = new Map<MethodName, Method>();
  for (const name of methodNames) {
    const own = Object.getOwnPropertyDescriptor(sender, name);
    if (own && (!('value' in own) || !own.configurable || !own.writable)) {
      throw new TypeError('SendStream方法合同不支持不可替换的自有方法');
    }
    originals.set(name, resolveMethod(sender, name));
  }

  let pipeCalled = false;
  let active = false;
  let depth = 0;
  let terminal = false;
  let failed = false;
  let finishOperation: (() => void) | undefined;
  let quarantined = false;
  const streams = new Set<ReadStream>();
  const releaseOperation = () => {
    if (quarantined || !terminal || depth !== 0 || !finishOperation) return;
    const finish = finishOperation;
    finishOperation = undefined;
    active = false;
    // 原异常仍交回原栈；只给既有fatal渠道一个事件机会，不造新拒绝或强标fatal。
    if (failed) setImmediate(finish);
    else finish();
  };
  const quarantine = () => {
    if (quarantined) return;
    quarantined = true;
    // 资源已分配后，即使可信owner违反不抛错合同，也不能丢掉原operation租约。
    try {
      owner('unsupported-stream');
    } catch {
      /* 原异常/原清理仍由原调用链负责。 */
    }
  };
  const isLocalReadStream = (value: unknown): value is ReadStream => {
    if (typeof value !== 'object' || value === null) return false;
    let current: object | null = value;
    while (current) {
      if (types.isProxy(current)) return false;
      if (current === localReadStreamPrototype) return true;
      current = Object.getPrototypeOf(current) as object | null;
    }
    return false;
  };
  const canRegisterClose = (stream: ReadStream) => {
    // addListener本身不读on/removeListener；newListener存在时却会动态调用emit。
    // 全新默认native fs流不带meta监听，未知meta/事件表不触碰，改走保留租约合同。
    const eventsDescriptor = Object.getOwnPropertyDescriptor(stream, '_events');
    if (!eventsDescriptor || !('value' in eventsDescriptor)) return false;
    const events: unknown = eventsDescriptor.value;
    if (typeof events !== 'object' || events === null || types.isProxy(events)) return false;
    const prototype = Object.getPrototypeOf(events) as object | null;
    if (prototype !== null) {
      if (prototype !== localObjectPrototype) return false;
      // 已核Node24默认表可继承本realm Object.prototype；只接受捕获的精确对象。
      // 不读取继承getter，也不将自定义/Proxy原型当普通Object.prototype放行。
      for (const name of ['close', 'newListener', 'removeListener']) {
        if (Object.getOwnPropertyDescriptor(localObjectPrototype, name)) return false;
      }
    }
    for (const name of Reflect.ownKeys(events)) {
      const descriptor = Object.getOwnPropertyDescriptor(events, name);
      if (!descriptor || !('value' in descriptor)) return false;
    }
    const meta = Object.getOwnPropertyDescriptor(events, 'newListener');
    const close = Object.getOwnPropertyDescriptor(events, 'close');
    const removeMeta = Object.getOwnPropertyDescriptor(events, 'removeListener');
    if (
      (meta && (!('value' in meta) || meta.value !== undefined)) ||
      (removeMeta && (!('value' in removeMeta) || removeMeta.value !== undefined)) ||
      (close && (!('value' in close) || close.value !== undefined))
    )
      return false;
    for (const name of ['_eventsCount', '_maxListeners']) {
      const descriptor = Object.getOwnPropertyDescriptor(stream, name);
      if (
        !descriptor ||
        !('value' in descriptor) ||
        (descriptor.value !== undefined && typeof descriptor.value !== 'number')
      )
        return false;
    }
    return true;
  };
  const observeStream = (value: unknown) => {
    // 固定send源码只会在createReadStream后、pipe前同步emit本地流。
    // 创建后的未知对象不新throw；否则可能改变原错误且让未知fd被误判为空闲。
    try {
      if (!isLocalReadStream(value) || !canRegisterClose(value)) {
        quarantine();
        return;
      }
      if (streams.has(value)) return;
      const finish = owner('read-stream');
      if (typeof finish !== 'function') {
        quarantine();
        return;
      }
      streams.add(value);
      let closed = false;
      Reflect.apply(intrinsicAddListener, value, [
        'close',
        () => {
          if (closed) return;
          closed = true;
          streams.delete(value);
          // 手写幂等callback，不让once wrapper去动态读取removeListener。
          if (failed) setImmediate(finish);
          else finish();
        },
      ]);
    } catch {
      // addListener可能因事件表冻结等原因失败；原库随后仍按原emit/pipe推进。
      quarantine();
    }
  };

  for (const name of methodNames) {
    const original = originals.get(name)!;
    const own = Object.getOwnPropertyDescriptor(sender, name);
    const wrapped: Method = function (this: unknown, ...args: unknown[]) {
      // 借用方法仍交给原receiver；不得把其它实例的工作归到本owner。
      if (this !== sender) return Reflect.apply(original, this, args);
      if (name === 'pipe') {
        if (pipeCalled) throw new Error('可信SendStream仅支持单次pipe');
        pipeCalled = true;
        const finish = owner('operation');
        if (typeof finish !== 'function') throw new TypeError('SendStream owner未返回有效租约');
        finishOperation = finish;
        active = true;
      }
      if (!active) return Reflect.apply(original, this, args);
      depth++;
      const isTerminal = name === 'send' || name === 'error' || name === 'redirect';
      try {
        // 不加error/directory listener；emit原本按listener存在性分支的语义保持。
        // 必须在原emit前登记，否则既存stream listener先throw会漏掉已创建的fd。
        if (name === 'emit' && args[0] === 'stream') observeStream(args[1]);
        return Reflect.apply(original, this, args);
      } catch (error) {
        failed = true;
        terminal = true;
        throw error;
      } finally {
        if (isTerminal) terminal = true;
        depth--;
        releaseOperation();
      }
    };
    Object.defineProperty(sender, name, {
      value: wrapped,
      writable: true,
      configurable: true,
      enumerable: own?.enumerable ?? false,
    });
  }
  observedSenders.add(sender);
  return sender;
}
