import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { App, Button, ConfigProvider, Dropdown, Modal, Tabs, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import { DownOutlined, HomeOutlined, ReloadOutlined } from '@ant-design/icons';
import { matchRoutes, useLocation, useNavigate } from 'react-router-dom';
import type { Location } from 'react-router-dom';
import { WorkspaceNavigationContext } from './workspaceNavigation';
import { ErrorBoundary } from '../ErrorBoundary';
import { trimWorkspaceCache } from './workspaceCache';
import { WorkspacePageActiveContext } from './workspaceActivity';
import './WorkspaceTabs.css';

export interface WorkspaceTabRoute {
  path: string;
  title: string;
}

interface WorkspaceTab {
  key: string;
  title: string;
  location: Location;
  revision: number;
  instanceId: symbol;
  lastAccess: number;
}

interface WorkspaceTabsProps {
  routes: WorkspaceTabRoute[];
  children: (location: Location) => React.ReactNode;
  onRefresh?: () => void;
}

const HOME_PATH = '/dashboard';
const homeTab: WorkspaceTab = {
  key: HOME_PATH,
  title: '工作台',
  location: { pathname: HOME_PATH, search: '', hash: '', state: null, key: 'workspace-home' },
  revision: 0,
  instanceId: Symbol(HOME_PATH),
  lastAccess: 0,
};

/** 每个标签提供独立的路由位置、滚动记录和浮层容器。 */
function WorkspacePage({ active, children }: { active: boolean; children: React.ReactNode }) {
  const popupRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef({ x: 0, y: 0 });
  const getPopupContainer = useCallback(() => popupRef.current || document.body, []);

  useLayoutEffect(() => {
    if (!active) return;
    window.scrollTo(scrollRef.current.x, scrollRef.current.y);
    const rememberScroll = () => {
      scrollRef.current = { x: window.scrollX, y: window.scrollY };
    };
    window.addEventListener('scroll', rememberScroll, { passive: true });
    // 图表、虚拟列表在从隐藏状态恢复后需要重新测量容器。
    window.dispatchEvent(new Event('resize'));
    return () => window.removeEventListener('scroll', rememberScroll);
  }, [active]);

  return (
    <div className="workspace-tab-page">
      <div ref={popupRef} className="workspace-tab-popups" />
      <ConfigProvider getPopupContainer={getPopupContainer}>
        <WorkspacePageActiveContext.Provider value={active}>
          <App component={false}>{children}</App>
        </WorkspacePageActiveContext.Provider>
      </ConfigProvider>
    </div>
  );
}

export default function WorkspaceTabs({ routes, children, onRefresh }: WorkspaceTabsProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => [{ ...homeTab, title: matchRoutes(routes, homeTab.location)?.at(-1)?.route.title || homeTab.title }]);
  const [previousLocation, setPreviousLocation] = useState<Location | null>(null);
  const activeKey = location.pathname;
  const activeKeyRef = useRef(activeKey);
  const tabsRef = useRef(tabs);
  const mountedRef = useRef(false);
  const discardPendingRef = useRef(false);
  const unsavedPagesRef = useRef(new Map<string, Set<symbol>>());
  const accessSequence = useRef(0);
  const [modal, contextHolder] = Modal.useModal();
  const navigateRef = useRef(navigate);
  const isHomeRedirect = activeKey === '/';

  useLayoutEffect(() => {
    tabsRef.current = tabs;
    activeKeyRef.current = activeKey;
    navigateRef.current = navigate;
  }, [tabs, activeKey, navigate]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    const preventUnload = (event: BeforeUnloadEvent) => {
      if (unsavedPagesRef.current.size === 0) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', preventUnload);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('beforeunload', preventUnload);
    };
  }, []);

  const registerUnsavedChanges = useCallback((sourcePath: string) => {
    const token = Symbol(sourcePath);
    const registrations = unsavedPagesRef.current.get(sourcePath) || new Set<symbol>();
    registrations.add(token);
    unsavedPagesRef.current.set(sourcePath, registrations);
    return () => {
      registrations.delete(token);
      if (registrations.size === 0 && unsavedPagesRef.current.get(sourcePath) === registrations) {
        unsavedPagesRef.current.delete(sourcePath);
      }
    };
  }, []);

  const confirmDiscard = useCallback((keys: string[], discard: () => void) => {
    if (!mountedRef.current) return;
    if (!keys.some(key => unsavedPagesRef.current.has(key))) {
      discard();
      return;
    }
    if (discardPendingRef.current) return;
    discardPendingRef.current = true;
    modal.confirm({
      title: '有未保存的更改',
      content: '放弃更改后，未保存的内容将丢失。',
      okText: '放弃更改',
      cancelText: '继续编辑',
      okButtonProps: { danger: true },
      onCancel: () => { discardPendingRef.current = false; },
      onOk: () => {
        discardPendingRef.current = false;
        if (mountedRef.current) discard();
      },
    });
  }, [modal]);

  // 在渲染当前地址之前同步标签，避免跳转或关闭时短暂显示旧页面。
  // 路径是身份；查询参数、锚点及路由 state 更新已有标签，不重复开页。
  if (previousLocation !== location) {
    setPreviousLocation(location);
    if (!isHomeRedirect) {
      const match = matchRoutes(routes, location)?.at(-1);
      const title = match
        ? `${match.route.title}${match.params.id ? ` · ${match.params.id}` : ''}`
        : '页面不存在';
      const existing = tabs.find(tab => tab.key === activeKey);
      const lastAccess = ++accessSequence.current;
      const nextTabs = existing
        ? tabs.map(tab => tab.key === activeKey ? { ...tab, title, location, lastAccess } : tab)
        : [...tabs, { key: activeKey, title, location, lastAccess, revision: 0, instanceId: Symbol(activeKey) }];
      setTabs(trimWorkspaceCache(nextTabs, activeKey, new Set(unsavedPagesRef.current.keys())));
    }
  }

  const selectTab = (key: string, replace = false) => {
    const tab = tabs.find(item => item.key === key);
    if (tab) navigate(tab.location, { state: tab.location.state, replace });
  };

  const closeTabs = (keys: string[]) => {
    const targets = tabsRef.current.filter(tab => tab.key !== HOME_PATH && keys.includes(tab.key));
    const targetIds = new Set(targets.map(tab => tab.instanceId));
    confirmDiscard(targets.map(tab => tab.key), () => {
      // 确认期间可能打开或切换页面，始终按最新状态关闭原先选中的标签。
      const current = tabsRef.current;
      const closingKeys = current.filter(tab => targetIds.has(tab.instanceId)).map(tab => tab.key);
      const remaining = current.filter(tab => !closingKeys.includes(tab.key));
      if (!remaining.some(tab => tab.key === activeKeyRef.current)) {
        const currentIndex = current.findIndex(tab => tab.key === activeKeyRef.current);
        const next = current.slice(0, currentIndex).reverse().find(tab => remaining.includes(tab))
          || remaining[0];
        if (next) navigateRef.current(next.location, { state: next.location.state, replace: true });
      }
      closingKeys.forEach(key => unsavedPagesRef.current.delete(key));
      setTabs(latest => latest.filter(tab => !closingKeys.includes(tab.key)));
    });
  };

  const refreshTab = (key: string) => {
    const instanceId = tabsRef.current.find(tab => tab.key === key)?.instanceId;
    confirmDiscard([key], () => {
      if (!tabsRef.current.some(tab => tab.key === key && tab.instanceId === instanceId)) return;
      unsavedPagesRef.current.delete(key);
      setTabs(current => current.map(tab => tab.key === key ? { ...tab, revision: tab.revision + 1, instanceId: Symbol(tab.key) } : tab));
      onRefresh?.();
    });
  };

  const finishPage = useCallback((sourcePath: string, destination: string) => {
    if (!mountedRef.current) return;
    unsavedPagesRef.current.delete(sourcePath);
    // 异步提交结束时，若用户已切到另一页，保留其当前工作位置。
    if (activeKeyRef.current === sourcePath) navigateRef.current(destination, { replace: true });
    setTabs(current => current
      .filter(tab => tab.key === HOME_PATH || tab.key !== sourcePath)
      .map(tab => tab.key === destination ? { ...tab, revision: tab.revision + 1, instanceId: Symbol(tab.key) } : tab));
  }, []);
  const cancelPage = useCallback((sourcePath: string, destination: string) => {
    const instanceId = tabsRef.current.find(tab => tab.key === sourcePath)?.instanceId;
    confirmDiscard([sourcePath], () => {
      if (tabsRef.current.some(tab => tab.key === sourcePath && tab.instanceId === instanceId)) {
        finishPage(sourcePath, destination);
      }
    });
  }, [confirmDiscard, finishPage]);
  const workspaceNavigation = useMemo(() => ({ finishPage, cancelPage, registerUnsavedChanges }),
    [finishPage, cancelPage, registerUnsavedChanges]);

  const getMenu = (key: string): MenuProps => {
    const index = tabs.findIndex(tab => tab.key === key);
    const otherKeys = tabs.filter(tab => tab.key !== HOME_PATH && tab.key !== key).map(tab => tab.key);
    const rightKeys = tabs.slice(index + 1).filter(tab => tab.key !== HOME_PATH).map(tab => tab.key);
    return {
      items: [
        { key: 'refresh', label: '刷新此页', icon: <ReloadOutlined /> },
        { type: 'divider' },
        { key: 'close', label: '关闭此页', disabled: key === HOME_PATH },
        { key: 'others', label: '关闭其他标签', disabled: otherKeys.length === 0 },
        { key: 'right', label: '关闭右侧标签', disabled: rightKeys.length === 0 },
        { key: 'all', label: '关闭全部标签', disabled: tabs.length === 1 },
      ],
      onClick: ({ key: action, domEvent }) => {
        // 菜单通过 Portal 渲染，阻止冒泡触发标签选择，后台刷新不应切走当前页。
        domEvent.stopPropagation();
        if (action === 'refresh') refreshTab(key);
        if (action === 'close') closeTabs([key]);
        if (action === 'others') closeTabs(otherKeys);
        if (action === 'right') closeTabs(rightKeys);
        if (action === 'all') closeTabs(tabs.map(tab => tab.key));
      },
    };
  };

  if (isHomeRedirect) return <>{children(location)}</>;

  return (
    <WorkspaceNavigationContext.Provider value={workspaceNavigation}>
      {contextHolder}
      <Tabs
        className="workspace-tabs"
        type="editable-card"
        size="small"
        hideAdd
        activeKey={activeKey}
        onChange={key => selectTab(key)}
        onEdit={(key, action) => { if (action === 'remove' && typeof key === 'string') closeTabs([key]); }}
        destroyOnHidden={false}
        locale={{ removeAriaLabel: '关闭标签', dropdownAriaLabel: '更多已打开的标签' }}
        more={{ icon: <DownOutlined aria-label="更多已打开的标签" />, trigger: 'click' }}
        tabBarExtraContent={
          <div className="workspace-tabs-actions">
            <Tooltip title="刷新当前页">
              <Button type="text" size="small" aria-label="刷新当前页" icon={<ReloadOutlined />} onClick={() => refreshTab(activeKey)} />
            </Tooltip>
            <Dropdown trigger={['click']} menu={getMenu(activeKey)} placement="bottomRight">
              <Button type="text" size="small" aria-label="标签页操作" icon={<DownOutlined />} />
            </Dropdown>
          </div>
        }
        items={tabs.map(tab => ({
          key: tab.key,
          closable: tab.key !== HOME_PATH,
          closeIcon: <span aria-label={`关闭${tab.title}`}>×</span>,
          label: (
            <Dropdown trigger={['contextMenu']} menu={getMenu(tab.key)}>
              <span className="workspace-tab-label" title={tab.title}>
                {tab.key === HOME_PATH ? <HomeOutlined aria-hidden="true" /> : null}
                <span>{tab.title}</span>
              </span>
            </Dropdown>
          ),
          children: (
            <WorkspacePage key={`${tab.key}:${tab.revision}`} active={tab.key === activeKey}>
              <ErrorBoundary resetKey={tab.location.key} diagnosticPathname={tab.location.pathname} onRetry={() => refreshTab(tab.key)} onBack={() => navigate(-1)}>
                {children(tab.location)}
              </ErrorBoundary>
            </WorkspacePage>
          ),
        }))}
      />
    </WorkspaceNavigationContext.Provider>
  );
}
