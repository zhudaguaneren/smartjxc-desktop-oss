import { createContext, useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

interface WorkspaceNavigation {
  finishPage: (sourcePath: string, destination: string) => void;
  cancelPage: (sourcePath: string, destination: string) => void;
  registerUnsavedChanges: (sourcePath: string) => () => void;
}

export const WorkspaceNavigationContext = createContext<WorkspaceNavigation | null>(null);

/** 保存成功时释放该页缓存；取消开单应使用未保存保护提供的 cancelPage。 */
export function useFinishWorkspacePage() {
  const workspace = useContext(WorkspaceNavigationContext);
  const location = useLocation();
  const navigate = useNavigate();
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  return useCallback((destination: string) => {
    // 已放弃或刷新的表单不能凭迟到的提交响应关闭同路径新开的页面。
    if (!mountedRef.current) return;
    if (workspace) workspace.finishPage(location.pathname, destination);
    else navigate(destination);
  }, [workspace, location.pathname, navigate]);
}

/** 登记当前页面的未保存内容；标签切换保留缓存，取消开单才确认放弃。 */
export function useWorkspaceUnsavedChanges(dirty: boolean) {
  const workspace = useContext(WorkspaceNavigationContext);
  const location = useLocation();
  const navigate = useNavigate();

  useLayoutEffect(() => {
    if (!dirty) return;
    if (workspace) return workspace.registerUnsavedChanges(location.pathname);
    // 独立页面没有工作台，仍需保护浏览器刷新或关闭。
    const preventUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', preventUnload);
    return () => window.removeEventListener('beforeunload', preventUnload);
  }, [dirty, workspace, location.pathname]);

  const cancelPage = useCallback((destination: string) => {
    if (workspace) workspace.cancelPage(location.pathname, destination);
    else if (!dirty || window.confirm('有未保存的更改，确定放弃更改并离开？')) navigate(destination);
  }, [workspace, location.pathname, navigate, dirty]);

  return { cancelPage };
}
