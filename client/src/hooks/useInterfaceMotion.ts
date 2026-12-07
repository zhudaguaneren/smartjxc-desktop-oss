import { useSyncExternalStore } from 'react';

let motionQuery: MediaQueryList | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const getMotionQuery = () => {
  if (!motionQuery && typeof window !== 'undefined' && window.matchMedia) {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  }
  return motionQuery;
};
const getSystemPreference = () => getMotionQuery()?.matches === true;
const getServerPreference = () => false;

function subscribe(listener: () => void) {
  const query = getMotionQuery();
  listeners.add(listener);
  if (listeners.size === 1) query?.addEventListener('change', notify);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) query?.removeEventListener('change', notify);
  };
}

/** 动画仅遵循操作系统的减少动态效果设置，不读取账号偏好。 */
export function useInterfaceMotion() {
  return useSyncExternalStore(subscribe, getSystemPreference, getServerPreference);
}
