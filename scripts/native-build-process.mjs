import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

async function waitForGroupExit(pid, timeoutMs) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try { process.kill(-pid, 0); }
    catch (error) {
      if (error.code === 'ESRCH') return true;
      if (error.code !== 'EPERM') throw error;
    }
    const remaining = end - Date.now();
    if (remaining <= 0) return false;
    await delay(Math.min(25, remaining));
  }
}

async function stopGroup(pid) {
  if (!pid) return;
  for (const [signal, waitMs] of [['SIGTERM', 1000], ['SIGKILL', 250]]) {
    try { process.kill(-pid, signal); }
    catch (error) { if (error.code === 'ESRCH') return; if (error.code !== 'EPERM') throw error; }
    if (await waitForGroupExit(pid, waitMs)) return;
  }
  throw new Error('无法确认原生构建进程组已退出');
}

export async function runBuildProcess(command, args, options, signal) {
  signal.throwIfAborted();
  const child = spawn(command, args, { ...options, detached: true });
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.once('close', (code, endedBy) => {
      if (code === 0) resolve();
      else reject(Object.assign(new Error('构建子命令失败'), { exitCode: code ?? 128 + (constants.signals[endedBy] || 1) }));
    });
  });
  let onAbort;
  try {
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
    });
    await Promise.race([done, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
    try { await stopGroup(child.pid); }
    catch (cause) { throw Object.assign(new Error('构建子进程清理失败', { cause }), { unconfirmedProcesses: true }); }
    await done.catch(() => {});
  }
}
