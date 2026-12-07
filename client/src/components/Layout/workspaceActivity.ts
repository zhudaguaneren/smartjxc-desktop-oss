import { createContext, useContext, useSyncExternalStore } from 'react';

export const WorkspacePageActiveContext = createContext(true);

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const isDocumentVisible = () => document.visibilityState !== 'hidden';

/** 标签和浏览器都可见时才执行后台刷新，独立页面默认处于活动状态。 */
export function useWorkspacePageActive() {
  const active = useContext(WorkspacePageActiveContext);
  const visible = useSyncExternalStore(subscribeVisibility, isDocumentVisible, () => true);
  return active && visible;
}
