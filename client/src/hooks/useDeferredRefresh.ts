import { useCallback, useLayoutEffect, useRef } from 'react';
import { clientLogger } from '../utils/logger';

/** 隐藏或离开文档时取消刷新；恢复后补刷，高频事件和在途更新分别合并为一轮。 */
export function useDeferredRefresh(refresh: (signal: AbortSignal) => Promise<void>, active: boolean, delay = 150) {
  const state = useRef({
    refresh, active, mounted: false, suspended: false, pending: true, running: false,
    timer: null as ReturnType<typeof setTimeout> | null,
    controller: null as AbortController | null,
    frame: null as number | null,
  });
  const cancelCurrent = useCallback(() => {
    const current = state.current;
    if (current.timer) clearTimeout(current.timer);
    current.timer = null;
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    current.frame = null;
    const controller = current.controller;
    current.controller = null;
    current.running = false;
    controller?.abort();
  }, []);
  const schedule = useCallback(function schedulePendingRefresh() {
    const current = state.current;
    if (!current.mounted || !current.active || current.suspended || current.running || current.timer || current.frame !== null || !current.pending) return;
    current.timer = setTimeout(() => {
      current.timer = null;
      if (!current.mounted || !current.active || current.suspended) return;
      // 导航开始到 pagehide 之间计时器仍可运行；可绘制帧会在取消离开后自然恢复。
      const frame = requestAnimationFrame(() => {
        if (current.frame !== frame) return;
        current.frame = null;
        if (!current.mounted || !current.active || current.suspended) return;
        const controller = new AbortController();
        const refreshCurrent = current.refresh;
        current.controller = controller;
        current.pending = false;
        current.running = true;
        void Promise.resolve().then(() => {
          if (!controller.signal.aborted) return refreshCurrent(controller.signal);
        }).catch(error => {
          if (!controller.signal.aborted) clientLogger.error('刷新页面失败:', error);
        }).finally(() => {
          // 已取消的旧请求即使迟到完成，也不能释放新一轮的刷新锁。
          if (current.controller !== controller) return;
          current.controller = null;
          current.running = false;
          schedulePendingRefresh();
        });
      });
      current.frame = frame;
    }, delay);
  }, [delay]);

  useLayoutEffect(() => {
    const current = state.current;
    current.refresh = refresh;
    current.active = active;
    current.mounted = true;
    current.pending = true;
    schedule();
    return () => {
      current.mounted = false;
      cancelCurrent();
    };
  }, [active, refresh, schedule, cancelCurrent]);

  useLayoutEffect(() => {
    const onPageHide = () => {
      state.current.suspended = true;
      state.current.pending = true;
      cancelCurrent();
    };
    const onPageShow = () => {
      state.current.suspended = false;
      state.current.pending = true;
      schedule();
    };
    // 硬导航不会保证 React 卸载，必须在文档离开时停止旧页面发起请求。
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [cancelCurrent, schedule]);

  return useCallback(() => {
    state.current.pending = true;
    schedule();
  }, [schedule]);
}
