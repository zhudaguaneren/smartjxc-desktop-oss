import { EventEmitter } from 'node:events';
import { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { Readable } from 'node:stream';
import { types } from 'node:util';
import * as zlib from 'node:zlib';
import type { Request, RequestHandler } from 'express';

export type BodyParserWorkKind = 'callback' | 'decoder' | 'unsupported-decoder';
/** 可信同步owner；finish也须同步且不抛错。资源身份不转移destroy/错误处理所有权。 */
export type BodyParserWorkOwner = (
  req: Request,
  kind: BodyParserWorkKind,
  resource?: object,
) => () => void;

type ParserScope = {
  req: Request;
  owner: BodyParserWorkOwner;
  quarantined: boolean;
};
type RequestCapability = { scope?: ParserScope };
const requests = new WeakMap<object, RequestCapability>();
const nativePipe = Readable.prototype.pipe;
const addListener = EventEmitter.prototype.addListener;
const localObjectPrototype = Object.prototype;
const decoderPrototypes = new Set<object>([
  zlib.Inflate.prototype,
  zlib.Gunzip.prototype,
  zlib.BrotliDecompress.prototype,
]);
const zstdConstructor: unknown = Reflect.get(zlib, 'ZstdDecompress');
const zstdPrototype: unknown =
  typeof zstdConstructor === 'function'
    ? Object.getOwnPropertyDescriptor(zstdConstructor, 'prototype')?.value
    : undefined;
if (zstdPrototype !== null && typeof zstdPrototype === 'object')
  decoderPrototypes.add(zstdPrototype);

/**
 * 精确本地原型只是支持形态，不是任意对象的native品牌证明。调用方必须提供已核实的
 * body-parser 2.4.0同步创建路径，且Node工厂/原型没有被外部插桩。未知形态原pipe照跑。
 */
const supportedDecoder = (value: unknown): value is object => {
  if (value === null || typeof value !== 'object' || types.isProxy(value)) return false;
  if (!decoderPrototypes.has(Object.getPrototypeOf(value))) return false;
  for (const name of ['on', 'once', 'addListener', 'removeListener', 'emit']) {
    if (Object.getOwnPropertyDescriptor(value, name)) return false;
  }
  const eventsDescriptor = Object.getOwnPropertyDescriptor(value, '_events');
  const countDescriptor = Object.getOwnPropertyDescriptor(value, '_eventsCount');
  if (
    !eventsDescriptor ||
    !('value' in eventsDescriptor) ||
    !countDescriptor ||
    !('value' in countDescriptor) ||
    eventsDescriptor.writable !== true ||
    countDescriptor.writable !== true ||
    typeof countDescriptor.value !== 'number'
  )
    return false;
  const events: unknown = eventsDescriptor.value;
  if (
    events === null ||
    typeof events !== 'object' ||
    types.isProxy(events) ||
    !Object.isExtensible(events)
  )
    return false;
  const eventsPrototype = Object.getPrototypeOf(events);
  if (eventsPrototype !== null && eventsPrototype !== localObjectPrototype) return false;
  // 原生事件表实际可用本地Object.prototype；不能让它的继承meta/accessor进入addListener。
  // 只查精确已捕获的本地原型descriptor，不遍历未知/Proxy原型，不读取任何getter。
  if (eventsPrototype === localObjectPrototype) {
    for (const name of ['close', 'newListener', 'removeListener']) {
      if (Object.getOwnPropertyDescriptor(localObjectPrototype, name)) return false;
    }
  }
  const descriptors = Object.getOwnPropertyDescriptors(events);
  for (const descriptor of Object.values(descriptors)) {
    if (!('value' in descriptor) || descriptor.writable !== true) return false;
  }
  for (const name of ['close', 'newListener', 'removeListener']) {
    // 不从普通descriptor汇总对象继承读取固定名字，null事件表也不触发全局meta getter。
    const descriptor = Object.getOwnPropertyDescriptor(events, name);
    if (descriptor && descriptor.value !== undefined) return false;
  }
  return true;
};

const retainUnsupported = (scope: ParserScope, target: unknown): void => {
  // 已经分配的opaque目标不能通过新throw使原parser跳过其清理。租约明确不结算；
  // 正式协调器必须让它阻止idle/关库，沿原25秒失败退出，不能宣称资源完成。
  scope.owner(
    scope.req,
    'unsupported-decoder',
    target !== null && (typeof target === 'object' || typeof target === 'function')
      ? target
      : undefined,
  );
};

const observeDecoder = (scope: ParserScope, target: unknown): void => {
  try {
    if (!supportedDecoder(target)) {
      retainUnsupported(scope, target);
      return;
    }
    const finish = scope.owner(scope.req, 'decoder', target);
    if (typeof finish !== 'function') {
      scope.quarantined = true;
      retainUnsupported(scope, target);
      return;
    }
    let closed = false;
    const onClose = () => {
      if (closed) return;
      closed = true;
      finish();
    };
    try {
      // 不使用once：它会动态读取目标的on/removeListener。不增加error监听。
      // 幂等监听随decoder回收，不主动remove引出额外removeListener meta事件。
      Reflect.apply(addListener, target, ['close', onClose]);
    } catch {
      // 登记失败时保留原decoder租约并另记unsupported，不把观察失败变成parser新异常。
      retainUnsupported(scope, target);
    }
  } catch {
    // owner或外部插桩违背可信合同也不打断已经分配资源的原pipe；至少保留callback租约，
    // 使受控停止失败，绝不借异常旁路报告idle。这里不处理原pipe自己的异常。
    scope.quarantined = true;
  }
};

const ownedPipe = function (this: IncomingMessage, ...args: unknown[]): unknown {
  const scope = requests.get(this)?.scope;
  if (scope) observeDecoder(scope, args[0]);
  // 原receiver、全部参数、原返回和同步异常；无scope时也不改变原资源行为。
  return Reflect.apply(nativePipe, this, args);
};

/**
 * 仅供以后createServer({IncomingMessage: OwnedParserIncomingMessage})显式选用。
 * Express4会替换req原型，故能力在原生构造时安装为own data property，品牌只存WeakMap。
 */
export class OwnedParserIncomingMessage extends IncomingMessage {
  constructor(socket: Socket) {
    super(socket);
    Object.defineProperty(this, 'pipe', {
      configurable: true,
      enumerable: false,
      writable: true,
      value: ownedPipe,
    });
    requests.set(this, {});
  }
}

/**
 * 仅支持可信body-parser同步初始化decoder的parser；不装饰任意middleware/异步pipe。
 * 未注入owner时严格返回原parser，不读req、descriptor或任何代理陷阱。
 */
export const withBodyParserWorkOwner = (
  parser: RequestHandler,
  owner?: BodyParserWorkOwner,
): RequestHandler => {
  if (owner === undefined) return parser;
  return function (this: unknown, ...input: Parameters<RequestHandler>) {
    const req = input[0];
    const capability = requests.get(req);
    // 先私有品牌，WeakMap查询Proxy不触发陷阱。不能依赖被Express替换的instanceof链。
    if (!capability) throw new Error('解析工作owner要求自有原生请求能力');
    const descriptor = Object.getOwnPropertyDescriptor(req, 'pipe');
    if (
      !descriptor ||
      !('value' in descriptor) ||
      descriptor.value !== ownedPipe ||
      descriptor.configurable !== true ||
      descriptor.writable !== true ||
      descriptor.enumerable !== false
    )
      throw new Error('解析工作owner的请求pipe能力已改变');
    const next = input[2];
    if (typeof next !== 'function') throw new Error('解析工作owner缺少next回调');
    // 在parser/I/O之前登记callback，owner首次抛错仍原样抛出且没有新资源。
    const finish = owner(req, 'callback');
    if (typeof finish !== 'function') throw new Error('解析工作owner未提供有效租约');
    const scope: ParserScope = { req, owner, quarantined: false };
    capability.scope = scope;
    let completionStarted = false;
    const clearScope = () => {
      if (capability.scope === scope) delete capability.scope;
    };
    const complete = (failed: boolean) => {
      if (completionStarted || scope.quarantined) return;
      completionStarted = true;
      // 仅已结算异常的原fatal事件机会屏障；上游显式catch仍保持handled，不主动标fatal。
      if (failed) setImmediate(finish);
      else finish();
    };
    const args = [...input];
    args[2] = function (this: unknown, ...values: unknown[]) {
      // JSON类型跳过可同步进入后继urlencoded；必须先退出自己的同步观察窗口。
      clearScope();
      let failed = false;
      try {
        return Reflect.apply(next, this, values);
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        complete(failed);
      }
    };
    try {
      return Reflect.apply(parser, this, args);
    } catch (error) {
      complete(true);
      throw error;
    } finally {
      // token比较，不清掉同步派生的新owner；异步后续pipe不属于本组件的覆盖合同。
      clearScope();
    }
  };
};
