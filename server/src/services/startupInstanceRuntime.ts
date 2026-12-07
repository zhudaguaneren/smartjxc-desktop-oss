import type { RequestHandler } from 'express';
import { types } from 'node:util';
import { createStartupInstanceBoundary } from '../middleware/startupInstanceBoundary';
import { createStartupInstanceCredential } from './startupInstanceCredential';
import {
  createStartupInstanceHandoffReceiver,
  createStartupInstanceHandoffSender,
} from './startupInstanceHandoff';

const handoffTimeoutMs = 5000;
const listeningType = 'smartjxc-api-listening-v1';

export interface StartupInstanceParentChannel {
  connected?: boolean;
  send?: (message: unknown, callback: (error: Error | null) => void) => boolean;
  once(event: 'disconnect', listener: () => void): unknown;
  off(event: 'disconnect', listener: () => void): unknown;
}

export interface StartupInstanceListeningEndpoint {
  readonly host: '127.0.0.1';
  readonly port: number;
}

export interface StartupInstanceRuntime {
  readonly boundary: RequestHandler;
  publishAfterListening(endpoint: StartupInstanceListeningEndpoint): Promise<void>;
  close(): void;
}

export interface StartupInstanceReadinessReceiver {
  acceptFromOwnedApi(source: unknown, message: unknown): void;
  /** 两条消息均接受后才返回端口；关闭后固定拒绝，不导出凭据原值。 */
  getListeningPort(): number | undefined;
  close(): void;
}

function snapshotOwnData(value: unknown): Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== 'object' || types.isProxy(value)) throw 0;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw 0;
  const fields = Object.getOwnPropertyDescriptors(value);
  const snapshot: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(fields)) {
    if (typeof key !== 'string') throw 0;
    const field = fields[key];
    if (!Object.prototype.hasOwnProperty.call(field, 'value') || !field.enumerable) throw 0;
    snapshot[key] = field.value as unknown;
  }
  return Object.freeze(snapshot);
}

function readEndpoint(fields: Readonly<Record<string, unknown>>): StartupInstanceListeningEndpoint {
  if (
    Object.keys(fields).length !== 2 ||
    fields.host !== '127.0.0.1' ||
    typeof fields.port !== 'number' ||
    !Number.isInteger(fields.port) ||
    fields.port < 1 ||
    fields.port > 65535
  )
    throw 0;
  return Object.freeze({ host: '127.0.0.1', port: fields.port });
}

/** 来源必须由本轮ChildProcess的listener绑定；schema或端口本身不证明来源。 */
export function createStartupInstanceReadinessReceiver(
  ownedApi: object,
): StartupInstanceReadinessReceiver {
  if (arguments.length !== 1) throw new TypeError('启动实例配对接收端需要唯一来源');
  const credential = createStartupInstanceHandoffReceiver(ownedApi);
  let closed = false;
  let accepted = false;
  let port: number | undefined;
  const close = () => {
    closed = true;
    accepted = false;
    port = undefined;
    credential.close();
  };
  return Object.freeze({
    acceptFromOwnedApi(source: unknown, message: unknown) {
      try {
        if (arguments.length !== 2 || closed || source !== ownedApi) throw 0;
        // 对原对象只取一次own-data快照；后续验证不重读原消息或访问器。
        const fields = snapshotOwnData(message);
        if (fields.type === listeningType) {
          if (port !== undefined || Object.keys(fields).length !== 3) throw 0;
          port = readEndpoint({ host: fields.host, port: fields.port }).port;
        } else {
          if (accepted) throw 0;
          // 复用既有严格两键协议及其校验，不复制凭据格式或重建身份。
          credential.acceptFromOwnedUtility(source, fields);
          accepted = true;
        }
      } catch {
        close();
        throw new TypeError('启动实例配对消息来源或内容无效');
      }
    },
    getListeningPort() {
      if (closed) throw new TypeError('启动实例配对接收端已关闭');
      return accepted ? port : undefined;
    },
    close,
  });
}

/** 每个API进程独立实例；当前边界尚未挂业务或重置路由。 */
export function createStartupInstanceRuntime(
  parent: StartupInstanceParentChannel,
  onParentDisconnect: () => void,
): StartupInstanceRuntime {
  if (
    arguments.length !== 2 ||
    parent === null ||
    typeof parent !== 'object' ||
    types.isProxy(parent) ||
    typeof onParentDisconnect !== 'function'
  ) {
    throw new TypeError('启动实例需要明确的父通道和断连处理');
  }
  let managed: boolean;
  try {
    managed = typeof parent.send === 'function';
    if (
      (parent.send !== undefined && !managed) ||
      (!managed && parent.connected !== undefined) ||
      typeof parent.once !== 'function' ||
      typeof parent.off !== 'function'
    )
      throw 0;
  } catch {
    throw new TypeError('启动实例父通道无效');
  }
  const credential = createStartupInstanceCredential();
  const sender = createStartupInstanceHandoffSender(credential);
  const verifyBoundary = createStartupInstanceBoundary(credential);
  let phase: 'created' | 'publishing' | 'published' | 'unpublished' | 'closed' = 'created';
  let cancelPublication: (() => void) | undefined;
  const close = () => {
    if (phase === 'closed') return;
    phase = 'closed';
    sender.close();
    if (managed) {
      try {
        parent.off('disconnect', disconnected);
      } catch {
        /* 关闭状态阻止迟到事件重入。 */
      }
    }
    const cancel = cancelPublication;
    cancelPublication = undefined;
    cancel?.();
  };
  const disconnected = () => {
    if (phase === 'closed') return;
    close();
    try {
      onParentDisconnect();
    } catch {
      throw new Error('启动实例父通道停机请求失败');
    }
  };
  if (managed) {
    try {
      parent.once('disconnect', disconnected);
      if (parent.connected !== true) disconnected();
    } catch {
      close();
      throw new Error('启动实例父通道初始化失败');
    }
  }
  const boundary: RequestHandler = (req, res, next) => {
    if (phase !== 'published') {
      res.setHeader('Cache-Control', 'no-store');
      res
        .status(403)
        .json({ success: false, code: 'STARTUP_INSTANCE_REJECTED', message: '启动实例凭据无效' });
      return;
    }
    verifyBoundary(req, res, next);
  };
  return Object.freeze({
    boundary,
    async publishAfterListening(endpoint: StartupInstanceListeningEndpoint) {
      if (phase !== 'created') throw new Error('启动实例已交接或关闭');
      phase = 'publishing';
      let listening: StartupInstanceListeningEndpoint;
      try {
        if (arguments.length !== 1) throw 0;
        listening = readEndpoint(snapshotOwnData(endpoint));
      } catch {
        close();
        throw new TypeError('启动实例监听地址无效');
      }
      if (!managed) {
        // 普通Node运行没有可信接收方，不导出；实例边界始终拒绝，不能回退到空secret。
        sender.close();
        phase = 'unpublished';
        return;
      }
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (failed: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          cancelPublication = undefined;
          if (failed) {
            close();
            reject(new Error('启动实例可信交接失败'));
          } else {
            phase = 'published';
            resolve();
          }
        };
        cancelPublication = () => finish(true);
        const timer = setTimeout(() => finish(true), handoffTimeoutMs);
        const send = (message: unknown, acknowledged: () => void) => {
          if (settled || phase !== 'publishing') return;
          try {
            if (parent.connected !== true) {
              disconnected();
              return;
            }
            const publish = parent.send;
            if (typeof publish !== 'function') throw 0;
            let called = false;
            // false仅背压；每条各等callback，重复或迟到callback不能追加发送或复活。
            publish.call(parent, message, (error) => {
              if (called || settled) return;
              called = true;
              if (error != null) finish(true);
              else acknowledged();
            });
          } catch {
            finish(true);
          }
        };
        try {
          // 保留原两键凭据消息；独立端口消息共享本次5000ms期限，不重新计时。
          send(sender.exportForTrustedMainHandoff(), () =>
            send(Object.freeze({ type: listeningType, ...listening }), () => finish(false)),
          );
        } catch {
          finish(true);
        }
      });
    },
    close,
  });
}
