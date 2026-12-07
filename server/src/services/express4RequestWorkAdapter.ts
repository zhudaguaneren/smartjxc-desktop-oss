import { ServerResponse, type IncomingMessage } from 'node:http';
import { types } from 'node:util';
import express, { type Express, type NextFunction, type Request } from 'express';
import { ExpressRequestWorkObserver, type HttpRequestWorkLedger } from './httpRequestWorkLedger';

type RuntimeHandler = (this: unknown, ...args: unknown[]) => unknown;
type GetLedger = (request: IncomingMessage) => HttpRequestWorkLedger | undefined;
type Edit = { target: object; key: string; descriptor: PropertyDescriptor };

const localRouter = express.Router();
const localRoute = localRouter.route('/');
const routerPrototype = Object.getPrototypeOf(localRouter) as object;
const routePrototype = Object.getPrototypeOf(localRoute) as object;
const layerPrototype = Object.getPrototypeOf(localRouter.stack[0]) as object;
const localAppHandle = (
  express.application as typeof express.application & { handle: RuntimeHandler }
).handle;
const nativeGetHeader = ServerResponse.prototype.getHeader;
const localResponse = express.response;
const localSend = Object.getOwnPropertyDescriptor(localResponse, 'send')?.value as unknown;
const installations = new WeakMap<object, { getLedger: GetLedger; observeNativeOptions?: true }>();
const ownedNodes = new WeakSet<object>();
const requestOwners = new WeakMap<
  Request,
  { ledger: HttpRequestWorkLedger; observer: ExpressRequestWorkObserver }
>();

/** 只核对当前请求已被实际派发观察选中的账本，不创建或借用归属。 */
export function ownsRequestWorkLedger(req: Request, ledger: HttpRequestWorkLedger): boolean {
  return requestOwners.get(req)?.ledger === ledger;
}

/** 仅处理自有文件桥已捕获的Express原next。未准入请求原样委派。 */
export function wrapOwnedFileNext(req: Request, next: NextFunction): NextFunction {
  return requestOwners.get(req)?.observer.wrapCallbackDispatch(req, next) ?? next;
}

const unsupported = (): never => {
  throw new TypeError('HTTP派发观察仅支持已挂载且结构固定的本地Express4路由');
};
const registrationClosed = (): never => {
  throw new Error('HTTP派发观察启用后路由登记已关闭');
};
const knownObject = (value: unknown): value is object =>
  value !== null &&
  (typeof value === 'object' || typeof value === 'function') &&
  !types.isProxy(value);

function data(target: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (!descriptor || !('value' in descriptor)) return unsupported();
  return descriptor.value as unknown;
}

function handler(value: unknown): RuntimeHandler {
  if (typeof value !== 'function' || types.isProxy(value)) return unsupported();
  return value as RuntimeHandler;
}

function arityOf(fn: RuntimeHandler): number {
  const arity = data(fn, 'length');
  if (typeof arity !== 'number' || !Number.isSafeInteger(arity) || arity < 0) return unsupported();
  return arity;
}

function denseList(value: unknown): unknown[] {
  if (
    !knownObject(value) ||
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    Reflect.ownKeys(value).length !== value.length + 1
  )
    return unsupported();
  for (let index = 0; index < value.length; index++) data(value, String(index));
  return value as unknown[];
}

function entries(value: unknown): [string, unknown][] {
  if (!knownObject(value) || Object.getPrototypeOf(value) !== Object.prototype)
    return unsupported();
  return Reflect.ownKeys(value).map<[string, unknown]>((key) => {
    if (typeof key !== 'string') return unsupported();
    return [key, data(value, key)];
  });
}

function localOptionsResponse(app: Express): object | undefined {
  const response = Object.getOwnPropertyDescriptor(app, 'response')?.value as unknown;
  if (
    !knownObject(response) ||
    Object.getPrototypeOf(response) !== localResponse ||
    Object.getOwnPropertyDescriptor(response, 'send') ||
    Object.getOwnPropertyDescriptor(localResponse, 'send')?.value !== localSend
  )
    return undefined;
  return response;
}

function observeNativeOptionsResponse(
  value: unknown,
  req: Request,
  observer: ExpressRequestWorkObserver,
  send: RuntimeHandler,
): boolean {
  if (
    !knownObject(value) ||
    Object.getPrototypeOf(value) !== ServerResponse.prototype ||
    Object.getOwnPropertyDescriptor(value, 'send') ||
    !Object.isExtensible(value)
  )
    return false;
  const observedSend = function (this: unknown, ...args: unknown[]) {
    const body = args[0];
    // 原生隐式终点在同一未转交的派发内，显式handler自身已取得独立工作。
    const finish =
      this === value &&
      req.method === 'OPTIONS' &&
      args.length === 1 &&
      typeof body === 'string' &&
      body.length > 0
        ? observer.captureNativeTerminal(req)
        : undefined;
    const matchesAllow =
      finish !== undefined && Reflect.apply(nativeGetHeader, value, ['Allow']) === body;
    const result = Reflect.apply(send, this, args);
    if (matchesAllow && result === value) finish?.();
    return result;
  };
  Object.defineProperty(observedSend, 'length', { value: arityOf(send) });
  // 原Express init 只替换response原型，不移除这次请求的自有方法。
  Object.defineProperty(value, 'send', {
    value: observedSend,
    writable: true,
    configurable: true,
  });
  return true;
}

/**
 * 只供可信Node在本地Express4全部挂载后、监听前调用。读取与固定均局限于当前路由图。
 * 无账本时不读取app。可信选择器在根入口同步执行一次，先于Express准入和路由。
 * 未登记请求沿原根链，缺省仍整条旁路OPTIONS。
 */
export function installExpress4RequestWorkAdapter(
  app: Express,
  getLedger?: GetLedger,
  observeNativeOptions?: true,
): void {
  if (getLedger === undefined) return;
  if (
    !knownObject(app) ||
    typeof app !== 'function' ||
    typeof getLedger !== 'function' ||
    types.isProxy(getLedger) ||
    (observeNativeOptions !== undefined && observeNativeOptions !== true) ||
    data(app, 'handle') !== localAppHandle
  )
    return unsupported();
  const installed = installations.get(app);
  if (installed?.getLedger === getLedger && installed.observeNativeOptions === observeNativeOptions)
    return;
  if (installed !== undefined) return unsupported();

  const nativeOptionsResponse = observeNativeOptions ? localOptionsResponse(app) : undefined;
  if (observeNativeOptions && nativeOptionsResponse === undefined) return unsupported();
  const nativeOptionsSend = nativeOptionsResponse === undefined ? undefined : handler(localSend);

  const root = data(app, '_router');
  const observer: ExpressRequestWorkObserver = new ExpressRequestWorkObserver((req) => {
    const owner = requestOwners.get(req);
    return owner?.observer === observer ? owner.ledger : undefined;
  });
  const edits: Edit[] = [];
  const containers = new Set<object>();
  const visited = new Set<object>();
  const visiting = new Set<object>();

  const pin = (target: object, key: string, value: unknown) => {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    const writable = descriptor
      ? 'value' in descriptor && descriptor.configurable === true
      : Object.isExtensible(target);
    if (!writable) return unsupported();
    edits.push({
      target,
      key,
      descriptor: {
        value,
        writable: false,
        configurable: false,
        enumerable: descriptor?.enumerable ?? false,
      },
    });
  };
  const ownContainer = (value: unknown): object => {
    if (!knownObject(value) || containers.has(value)) return unsupported();
    containers.add(value);
    return value;
  };
  const wrap = (original: RuntimeHandler, requestIndex: number, nextIndex: number) => {
    const arity = arityOf(original);
    const wrapped = function (this: unknown, ...args: unknown[]) {
      return observer.invokeLeaf(original, this, args, requestIndex, nextIndex);
    };
    Object.defineProperty(wrapped, 'length', { value: arity });
    return wrapped;
  };
  const checkNode = (value: unknown, prototype: object): object => {
    if (
      !knownObject(value) ||
      Object.getPrototypeOf(value) !== prototype ||
      ownedNodes.has(value) ||
      visiting.has(value)
    )
      return unsupported();
    return value;
  };
  const stackFor = (node: object) => {
    const stack = denseList(data(node, 'stack'));
    ownContainer(stack);
    pin(node, 'stack', stack);
    return stack;
  };

  function visitLayer(value: unknown, inRoute: boolean): void {
    const layer = checkNode(value, layerPrototype);
    if (visited.has(layer)) return unsupported();
    visited.add(layer);
    const original = handler(data(layer, 'handle'));
    if (!inRoute) {
      const route = data(layer, 'route');
      pin(layer, 'route', route);
      if (route !== undefined) {
        visitRoute(route);
        pin(layer, 'handle', original);
        return;
      }
    }
    if (Object.getPrototypeOf(original) === routerPrototype) {
      visitRouter(original);
      pin(layer, 'handle', original);
      return;
    }
    // Express的mounted_app闭包及直接作为handler传入的子应用都属于独立派发根。
    const applicationHandle = Object.getOwnPropertyDescriptor(original, 'handle');
    if (
      data(original, 'name') === 'mounted_app' ||
      (applicationHandle &&
        (!('value' in applicationHandle) || applicationHandle.value === localAppHandle))
    )
      return unsupported();
    const arity = arityOf(original);
    pin(
      layer,
      'handle',
      arity > 4 ? original : wrap(original, arity === 4 ? 1 : 0, arity === 4 ? 3 : 2),
    );
  }

  function visitRoute(value: unknown): void {
    const route = checkNode(value, routePrototype);
    if (visited.has(route)) return unsupported();
    visited.add(route);
    const methods = data(route, 'methods');
    if (entries(methods).some(([, enabled]) => typeof enabled !== 'boolean')) return unsupported();
    ownContainer(methods);
    pin(route, 'methods', methods);
    for (const layer of stackFor(route)) visitLayer(layer, true);
  }

  function visitRouter(value: unknown): void {
    const router = checkNode(value, routerPrototype);
    if (visited.has(router)) return;
    if (typeof router !== 'function' || Object.getOwnPropertyDescriptor(router, 'handle'))
      return unsupported();
    visited.add(router);
    visiting.add(router);
    for (const layer of stackFor(router)) visitLayer(layer, false);
    const params = ownContainer(data(router, 'params'));
    for (const [, value] of entries(params)) {
      const callbacks = denseList(value);
      ownContainer(callbacks);
      for (let index = 0; index < callbacks.length; index++) {
        pin(callbacks, String(index), wrap(handler(callbacks[index]), 0, 2));
      }
    }
    pin(router, 'params', params);
    const paramFactories = denseList(data(router, '_params'));
    if (paramFactories.length !== 0) return unsupported();
    ownContainer(paramFactories);
    pin(router, '_params', paramFactories);
    for (const name of ['use', 'route', 'param']) {
      if (Object.getOwnPropertyDescriptor(router, name)) return unsupported();
      pin(router, name, registrationClosed);
    }
    visiting.delete(router);
  }

  visitRouter(root);
  if (!knownObject(root)) return unsupported();
  const originalRoot = handler(data(routerPrototype, 'handle'));
  const observedRoot = function (this: unknown, ...args: unknown[]) {
    const req = args[0] as Request;
    const out = args[2];
    const isOptions = req.method === 'OPTIONS';
    if ((isOptions && nativeOptionsSend === undefined) || typeof out !== 'function')
      return Reflect.apply(originalRoot, this, args);
    const ledger = getLedger(req);
    if (ledger === undefined) return Reflect.apply(originalRoot, this, args);
    if (
      isOptions &&
      nativeOptionsSend !== undefined &&
      (localOptionsResponse(app) !== nativeOptionsResponse ||
        !observeNativeOptionsResponse(args[1], req, observer, nativeOptionsSend))
    )
      return Reflect.apply(out, this, [new TypeError('原生OPTIONS响应归属未确认')]);
    requestOwners.set(req, { ledger, observer });
    return observer.runRoot(
      req,
      (observedOut) => {
        const input = [...args];
        input[2] = observedOut;
        return Reflect.apply(originalRoot, this, input);
      },
      out as RuntimeHandler,
    );
  };
  Object.defineProperty(observedRoot, 'length', { value: arityOf(originalRoot) });
  pin(root, 'handle', observedRoot);
  pin(app, '_router', root);
  // 整图的可信数据描述符验证完成后才安装。请求期原layer.params/path仍可写。
  for (const { target, key, descriptor } of edits) Object.defineProperty(target, key, descriptor);
  for (const container of containers) Object.freeze(container);
  for (const node of visited) ownedNodes.add(node);
  installations.set(app, { getLedger, observeNativeOptions });
}
