import { EventEmitter } from 'node:events';
import type { StartupInstanceParentChannel } from './startupInstanceRuntime';

interface ParentPort {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (event: { data: unknown }) => void): unknown;
}

/** Electron 消息通过 event.data 读取，只在受管 utility 内适配既有可信交接。 */
export function createElectronParentChannel(
  port: ParentPort,
  shutdown: () => void,
): StartupInstanceParentChannel {
  const events = new EventEmitter();
  let connected = true;
  port.on('message', ({ data }) => {
    if (data === 'smartjxc-shutdown-v1' && connected) {
      connected = false;
      shutdown();
      events.emit('disconnect');
    }
  });
  return {
    get connected() {
      return connected;
    },
    send(message, callback) {
      if (!connected) {
        callback(new Error('Electron 父通道已关闭'));
        return false;
      }
      try {
        port.postMessage(message);
        callback(null);
        return true;
      } catch {
        connected = false;
        callback(new Error('Electron 父通道发送失败'));
        events.emit('disconnect');
        return false;
      }
    },
    once: (event, listener) => events.once(event, listener),
    off: (event, listener) => events.off(event, listener),
  };
}
