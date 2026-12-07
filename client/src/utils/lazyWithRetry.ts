import { createElement, lazy, type LazyExoticComponent } from 'react';

export const LAZY_IMPORT_RETRY_STORAGE_KEY = 'smartjxc:lazy-import-retry';

export type DynamicImportRecoveryResult = 'reloaded' | 'already-reloaded' | 'unrecoverable';

export interface DynamicImportRecoveryEnvironment {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  location?: Pick<Location, 'reload'> | null;
}

const RECOVERABLE_DYNAMIC_IMPORT_PATTERNS = [
  'Failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'Importing a module script failed',
  'ChunkLoadError',
  'Loading chunk',
];

function getBrowserRecoveryEnvironment(): DynamicImportRecoveryEnvironment {
  if (typeof window === 'undefined') {
    return {};
  }

  let storage: DynamicImportRecoveryEnvironment['storage'] = null;

  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }

  return {
    storage,
    location: window.location,
  };
}

function getDynamicImportErrorText(error: unknown) {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }

  if (typeof error === 'string') {
    return error;
  }

  return '';
}

export function isRecoverableDynamicImportError(error: unknown) {
  const errorText = getDynamicImportErrorText(error).toLowerCase();

  return RECOVERABLE_DYNAMIC_IMPORT_PATTERNS.some((pattern) => errorText.includes(pattern.toLowerCase()));
}

export function clearDynamicImportRetry(importKey: string, env: DynamicImportRecoveryEnvironment = getBrowserRecoveryEnvironment()) {
  const lastImportKey = env.storage?.getItem(LAZY_IMPORT_RETRY_STORAGE_KEY);

  if (lastImportKey === importKey) {
    env.storage?.removeItem(LAZY_IMPORT_RETRY_STORAGE_KEY);
  }
}

export function recoverFromDynamicImportError(
  importKey: string,
  error: unknown,
  env: DynamicImportRecoveryEnvironment = getBrowserRecoveryEnvironment(),
): DynamicImportRecoveryResult {
  if (!isRecoverableDynamicImportError(error)) {
    clearDynamicImportRetry(importKey, env);
    return 'unrecoverable';
  }

  if (!env.storage || !env.location) {
    return 'unrecoverable';
  }

  const lastImportKey = env.storage.getItem(LAZY_IMPORT_RETRY_STORAGE_KEY);

  if (lastImportKey === importKey) {
    env.storage.removeItem(LAZY_IMPORT_RETRY_STORAGE_KEY);
    return 'already-reloaded';
  }

  env.storage.setItem(LAZY_IMPORT_RETRY_STORAGE_KEY, importKey);
  env.location.reload();
  return 'reloaded';
}

type LazyComponent = Awaited<ReturnType<Parameters<typeof lazy>[0]>>['default'];

function trackImportDeparture() {
  const browser = typeof window === 'undefined' ? undefined : window;
  let attempted = false;
  const onBeforeUnload = () => { attempted = true; };
  const dispose = () => {
    browser?.removeEventListener('beforeunload', onBeforeUnload);
    browser?.removeEventListener('pagehide', onPageHide);
  };
  const onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) {
      attempted = true;
      dispose();
    }
  };
  browser?.addEventListener('beforeunload', onBeforeUnload);
  browser?.addEventListener('pagehide', onPageHide);
  return { wasAttempted: () => attempted, dispose };
}

function InterruptedPageLoad() {
  return createElement('section', {
    role: 'status', 'aria-label': '页面加载未完成',
    style: { padding: 24, textAlign: 'center' },
  },
  createElement('p', null, '页面加载未完成'),
  createElement('button', {
    type: 'button',
    onClick: () => window.location.reload(),
  }, '重新加载页面'));
}

function waitForRecoveryFrame(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const browser = window;

  return new Promise((resolve) => {
    let frame: number | undefined;
    let generation = 0;
    let pageHidden = false;
    let disposed = false;
    const cancelFrame = () => {
      generation += 1;
      if (frame !== undefined) browser.cancelAnimationFrame(frame);
      frame = undefined;
    };
    const dispose = () => {
      disposed = true;
      cancelFrame();
      browser.removeEventListener('pagehide', onPageHide);
      browser.removeEventListener('pageshow', onPageShow);
    };
    const scheduleFrame = () => {
      if (disposed || pageHidden || frame !== undefined) return;
      const currentGeneration = generation;
      frame = browser.requestAnimationFrame(() => {
        if (disposed || pageHidden || currentGeneration !== generation) return;
        dispose();
        resolve();
      });
    };
    const onPageHide = (event: PageTransitionEvent) => {
      pageHidden = true;
      cancelFrame();
      if (!event.persisted) dispose();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      pageHidden = false;
      scheduleFrame();
    };
    browser.addEventListener('pagehide', onPageHide);
    browser.addEventListener('pageshow', onPageShow);
    scheduleFrame();
  });
}

export function lazyWithRetry<T extends LazyComponent>(
  importer: () => Promise<{ default: T }>,
  importKey: string,
): LazyExoticComponent<T> {
  return lazy(async () => {
    // 只记录本次导入的离开尝试；取消原生确认没有可靠的跨浏览器完成事件。
    const departure = trackImportDeparture();
    try {
      const module = await importer();
      clearDynamicImportRetry(importKey);
      return module;
    } catch (error) {
      if (isRecoverableDynamicImportError(error)) {
        if (!departure.wasAttempted()) await waitForRecoveryFrame();
        // Firefox 在待导航期间仍会绘制；离开尝试后的失败改由用户决定是否重载。
        // 回退不依赖业务组件的 props，也不将预期的导航取消抛入页面错误边界。
        if (departure.wasAttempted()) return { default: InterruptedPageLoad as unknown as T };
      }
      const recoveryResult = recoverFromDynamicImportError(importKey, error);

      if (recoveryResult === 'reloaded') {
        return new Promise<never>(() => {});
      }

      throw error;
    } finally {
      departure.dispose();
    }
  });
}
