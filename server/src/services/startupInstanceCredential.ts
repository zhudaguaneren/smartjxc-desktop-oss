import { randomBytes, timingSafeEqual } from 'node:crypto';

export interface StartupInstanceCredential {
  /** 仅供未来受控main/utility交接；不得进入HTTP响应、renderer、URL或日志。 */
  exportForTrustedStartupHandoff(): string;
}

const ownedCredentials = new WeakMap<object, Buffer>();

/** 每次API启动独立创建；不接收开关、外部secret、JWT或公开SPA marker。 */
export function createStartupInstanceCredential(): StartupInstanceCredential {
  if (arguments.length !== 0) throw new TypeError('启动实例凭据不接受外部配置');
  const secret = randomBytes(32);
  const credential = Object.freeze({
    exportForTrustedStartupHandoff: () => secret.toString('hex'),
  });
  ownedCredentials.set(credential, secret);
  return credential;
}

/** 只认进程内自有对象，不读取调用方的方法、访问器或可序列化字段。 */
export function createStartupInstanceVerifier(
  credential: unknown,
): (candidate: unknown) => boolean {
  if (credential === null || typeof credential !== 'object' || !ownedCredentials.has(credential)) {
    throw new TypeError('启动实例校验器需要本进程创建的凭据对象');
  }
  const secret = ownedCredentials.get(credential)!;
  return (candidate) => {
    if (typeof candidate !== 'string' || !/^[a-f0-9]{64}$/.test(candidate)) return false;
    // 格式限定为32字节，比较双方定长；不对输入做trim、大小写或编码转换。
    return timingSafeEqual(secret, Buffer.from(candidate, 'hex'));
  };
}
