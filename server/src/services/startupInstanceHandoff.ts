import { types } from 'node:util';
import {
  createStartupInstanceVerifier,
  type StartupInstanceCredential,
} from './startupInstanceCredential';

const handoffType = 'smartjxc-startup-instance-v1';

export interface StartupInstanceHandoffSender {
  exportForTrustedMainHandoff(): unknown;
  close(): void;
}

export interface StartupInstanceHandoffReceiver {
  acceptFromOwnedUtility(source: unknown, message: unknown): void;
  exportForTrustedSessionHandoff(): string;
  close(): void;
}

/** 可信进程间的显式交接；尚未接入生产启动或renderer。 */
export function createStartupInstanceHandoffSender(
  credential: StartupInstanceCredential,
): StartupInstanceHandoffSender {
  if (arguments.length !== 1) throw new TypeError('启动实例发送端不接受额外配置');
  // 自有对象校验不读取调用方属性；不把伪造对象的方法当可信导出器。
  createStartupInstanceVerifier(credential);
  let ownedCredential: StartupInstanceCredential | undefined = credential;
  const close = () => {
    ownedCredential = undefined;
  };
  return Object.freeze({
    exportForTrustedMainHandoff() {
      if (!ownedCredential) throw new TypeError('启动实例发送端已关闭');
      const current = ownedCredential;
      close();
      // 此消息包含原值，只允许交给本轮utility绑定的主进程IPC。
      return Object.freeze({
        type: handoffType,
        credential: current.exportForTrustedStartupHandoff(),
      });
    },
    close,
  });
}

function readHandoff(message: unknown): string {
  try {
    if (message === null || typeof message !== 'object' || types.isProxy(message)) throw 0;
    const prototype: unknown = Object.getPrototypeOf(message);
    if (prototype !== Object.prototype && prototype !== null) throw 0;
    const fields = Object.getOwnPropertyDescriptors(message);
    const keys = Reflect.ownKeys(fields);
    if (keys.length !== 2 || !keys.includes('type') || !keys.includes('credential')) throw 0;
    const type = fields.type;
    const credential = fields.credential;
    if (
      !Object.prototype.hasOwnProperty.call(type, 'value') ||
      !Object.prototype.hasOwnProperty.call(credential, 'value') ||
      !type.enumerable ||
      !credential.enumerable ||
      type.value !== handoffType ||
      typeof credential.value !== 'string' ||
      !/^[a-f0-9]{64}$/.test(credential.value)
    )
      throw 0;
    return credential.value as string;
  } catch {
    // 不复制原输入、getter/Proxy错误或cause。
    throw new TypeError('启动实例交接消息无效');
  }
}

/** source身份由本轮utility listener绑定；消息schema本身不证明发送进程身份。 */
export function createStartupInstanceHandoffReceiver(
  ownedUtility: object,
): StartupInstanceHandoffReceiver {
  if (
    arguments.length !== 1 ||
    ownedUtility === null ||
    typeof ownedUtility !== 'object' ||
    types.isProxy(ownedUtility)
  )
    throw new TypeError('启动实例接收端需要本轮utility对象');
  let state: 'pending' | 'accepted' | 'closed' = 'pending';
  let credential: string | undefined;
  const close = () => {
    state = 'closed';
    credential = undefined;
  };
  return Object.freeze({
    acceptFromOwnedUtility(source: unknown, message: unknown) {
      if (state !== 'pending' || source !== ownedUtility) {
        close();
        throw new TypeError('启动实例交接来源或状态无效');
      }
      try {
        credential = readHandoff(message);
        state = 'accepted';
      } catch {
        close();
        throw new TypeError('启动实例交接消息无效');
      }
    },
    exportForTrustedSessionHandoff() {
      if (state !== 'accepted' || credential === undefined)
        throw new TypeError('启动实例接收端未就绪或已关闭');
      return credential;
    },
    close,
  });
}
