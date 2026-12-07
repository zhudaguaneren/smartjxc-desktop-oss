import desktopBranding from '../../../../shared/desktop-branding.json';
import { ManagementTheme } from '../Workspace/ManagementTheme';
import { RefinedWorkspace } from '../Workspace/RefinedWorkspace';
import '../Workspace/RefinedModule.css';
import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import type { Location } from 'react-router-dom';
import {
  Layout,
  Menu,
  Avatar,
  Dropdown,
  Space,
  theme,
  Tag,
  Form,
  Input,
  Badge,
  Modal,
  App,
  Drawer,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  DashboardOutlined,
  ShoppingCartOutlined,
  ShoppingOutlined,
  AppstoreOutlined,
  UserOutlined,
  InboxOutlined,
  MoneyCollectOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  LogoutOutlined,
  KeyOutlined,
  CloseOutlined,
  DownOutlined,
  DatabaseOutlined,
  ProfileOutlined,
  SolutionOutlined,
  ContactsOutlined,
  FolderOutlined,
  SettingOutlined,
  FileTextOutlined,
  CarOutlined,
  ClockCircleOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import { useUserStore, getRoleLabel, type UserRole } from '../../stores/userStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { changePassword, logout as logoutSession } from '../../services/auth';
import { getPendingApprovalCount } from '../../services/pending';
import { subscribeTodoRefresh } from '../../utils/todoEvents';
import { getSessionRevision, subscribeSessionChange } from '../../lib/sessionBoundary';
import PendingApprovalModal from '../PendingApprovalModal';
import { clientLogger } from '../../utils/logger';
import { useInterfaceMotion } from '../../hooks/useInterfaceMotion';
import WorkspaceTabs from './WorkspaceTabs';
import type { WorkspaceTabRoute } from './WorkspaceTabs';
import { useSidebarIndicator } from './useSidebarIndicator';
import './MainLayout.css';

const { Header, Sider, Content } = Layout;

interface MainLayoutProps {
  children: React.ReactNode | ((location: Location) => React.ReactNode);
  tabRoutes?: WorkspaceTabRoute[];
}

// 角色标签颜色映射
const roleColors: Record<UserRole, string> = {
  admin: '#164b91',
  manager: '#285b98',
  staff: '#0f766e',
};

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'smartjxc-sidebar-collapsed';

function readRememberedSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch (error) {
    clientLogger.error('读取侧边栏折叠状态失败:', error);
    return false;
  }
}

const MainLayout: React.FC<MainLayoutProps> = ({ children, tabRoutes }) => {
  const layoutRef = useRef<HTMLElement>(null);
  const shouldReduceMotion = useInterfaceMotion();
  const [collapsed, setCollapsed] = useState(readRememberedSidebarCollapsed);
  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [todoCount, setTodoCount] = useState(0);
  const [todoRefreshRevision, setTodoRefreshRevision] = useState(0);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [mobileMenuVisible, setMobileMenuVisible] = useState(false);
  const [userMenuVisible, setUserMenuVisible] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout, hasPermission, hasRole, token } = useUserStore();
  const canViewPending = hasPermission('pending:view');
  const canViewFinance = hasRole(['admin', 'manager']) && hasPermission('finance:view');
  const sessionRevision = useSyncExternalStore(subscribeSessionChange, getSessionRevision, getSessionRevision);
  const { systemName, fetchSettings, sidebarStyle } = useSettingsStore();
  const sidebarTheme = ['light', 'eyecare', 'tech', 'classic'].includes(sidebarStyle) ? sidebarStyle : 'dark';
  const sidebarThemeClass = `sidebar-theme-${sidebarTheme}`;
  const menuPopupClassName = `sidebar-menu-popup ${sidebarThemeClass}${shouldReduceMotion ? ' sidebar-motion-reduced' : ''}`;
  const compactBrand = collapsed && !isMobile;
  const { token: themeToken } = theme.useToken();
  const { colorBgContainer, borderRadiusLG } = themeToken;
  const [passwordForm] = Form.useForm();
  const { modal, message } = App.useApp();

  useLayoutEffect(() => {
    // 首次提交先建立外壳布局，避免 WebKit 向导航栏和侧栏的观察器投递未布局的零尺寸。
    layoutRef.current?.getBoundingClientRect();
  }, []);

  const updateCollapsedState = (nextCollapsed: boolean) => {
    setCollapsed(nextCollapsed);

    try {
      localStorage.setItem('smartjxc-sidebar-collapsed', String(nextCollapsed));
    } catch (error) {
      clientLogger.error('保存侧边栏折叠状态失败:', error);
    }
  };

  // 监听窗口大小变化
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
      if (mobile) {
        setCollapsed(true);
        return;
      }

      setCollapsed(readRememberedSidebarCollapsed());
    };
    window.addEventListener('resize', handleResize);
    // 初始化时检查
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (isMobile) {
      return;
    }

    setCollapsed(readRememberedSidebarCollapsed());
  }, [isMobile]);

  // Fetch system settings on mount
  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    setTodoCount(0);
  }, [sessionRevision]);

  // 进入、切换和明确刷新工作区时重新读取数量，继续接收本地业务成功事件。
  useEffect(() => {
    let disposed = false;
    let requestId = 0;
    const fetchTodoCount = async () => {
      const currentRequestId = ++requestId;
      const requestSessionRevision = getSessionRevision();
      const isCurrent = () => !disposed && currentRequestId === requestId && requestSessionRevision === getSessionRevision();
      try {
        const response = await getPendingApprovalCount();
        if (isCurrent() && response.success) {
          setTodoCount(response.data.totalCount || 0);
        }
      } catch (error) {
        if (isCurrent()) clientLogger.error('获取待办数量失败:', error);
      }
    };
    if (token && canViewPending) {
      void fetchTodoCount();
      const unsubscribe = subscribeTodoRefresh(() => { void fetchTodoCount(); });
      return () => {
        disposed = true;
        unsubscribe();
      };
    }
    setTodoCount(0);
  }, [canViewPending, token, sessionRevision, location.key, todoRefreshRevision]);

  // 获取当前选中的菜单项和打开的子菜单
  const getSelectedKeys = () => {
    const path = location.pathname;
    return [path.startsWith('/categories') ? '/products' : `/${path.split('/')[1]}`];
  };

  const getOpenKeys = () => {
    const path = location.pathname;
    // 主数据管理的子路径
    if (['/products', '/categories', '/suppliers', '/customers'].some(p => path.startsWith(p))) {
      return ['masterData'];
    }
    // 系统管理的子路径
    if (['/settings', '/database', '/logs'].some(p => path.startsWith(p))) {
      return ['systemManage'];
    }
    return [];
  };

  const [openKeys, setOpenKeys] = useState<string[]>(() => compactBrand ? [] : getOpenKeys());

  useEffect(() => {
    // 折叠菜单的 openKeys 控制浮层，路由切换不能自动弹出父组。
    if (compactBrand) {
      setOpenKeys(keys => keys.length ? [] : keys);
      return;
    }
    const path = location.pathname;
    const group = ['/products', '/categories', '/suppliers', '/customers'].some(item => path.startsWith(item))
      ? 'masterData'
      : ['/settings', '/database', '/logs'].some(item => path.startsWith(item)) ? 'systemManage' : null;
    if (group) setOpenKeys(keys => keys.includes(group) ? keys : [...keys, group]);
  }, [compactBrand, location.pathname]);

  // 根据权限构建菜单项
  const menuItems = useMemo(() => {
    const workbenchItems: MenuProps['items'] = [];
    const businessItems: MenuProps['items'] = [];
    const systemItems: MenuProps['items'] = [];

    // ════════════════════════════════════════════
    // 📊 仪表盘与待办 - 所有已登录用户可见
    // ════════════════════════════════════════════
    workbenchItems.push({
      key: '/dashboard',
      icon: <DashboardOutlined />,
      label: '工作台',
    });

    if (canViewPending) {
      workbenchItems.push({
        key: '/todo',
        icon: (
          <span className="sidebar-todo-icon">
            <ClockCircleOutlined />
            {compactBrand && todoCount > 0 && (
              <Badge className="sidebar-todo-badge" count={todoCount} overflowCount={99} size="small" />
            )}
          </span>
        ),
        label: (
          <span className="sidebar-item-label">
            <span>待办事项</span>
            {!compactBrand && todoCount > 0 && (
              <span className="sidebar-todo-count" aria-label={`${todoCount} 项待办`}>
                {todoCount > 99 ? '99+' : todoCount}
              </span>
            )}
          </span>
        ),
        title: todoCount > 0 ? `待办事项（${todoCount} 项）` : '待办事项',
      });
    }

    // ════════════════════════════════════════════
    // 🏢 核心业务模块
    // ════════════════════════════════════════════

    if (hasPermission('purchases:view')) {
      businessItems.push({
        key: '/purchase',
        icon: <ShoppingCartOutlined />,
        label: '采购管理',
      });
    }

    if (hasPermission('quotes:view')) {
      businessItems.push({
        key: '/quotes',
        icon: <ProfileOutlined />,
        label: '报价管理',
      });
    }

    if (hasPermission('sales:view')) {
      businessItems.push({
        key: '/sales',
        icon: <ShoppingOutlined />,
        label: '销售管理',
      });

      businessItems.push({
        key: '/deliveries',
        icon: <CarOutlined />,
        label: '送货管理',
      });
    }

    if (hasPermission('stock:view')) {
      businessItems.push({
        key: '/stock',
        icon: <InboxOutlined />,
        label: '库存管理',
      });
    }

    if (canViewFinance) {
      businessItems.push({
        key: '/finance',
        icon: <MoneyCollectOutlined />,
        label: '财务管理',
      });
    }

    // ════════════════════════════════════════════
    // 📦 主数据管理（折叠分组）
    // ════════════════════════════════════════════
    const masterDataChildren: MenuProps['items'] = [];

    if (hasPermission('suppliers:view')) {
      masterDataChildren.push({
        key: '/suppliers',
        icon: <SolutionOutlined />,
        label: '供应商管理',
      });
    }

    if (hasPermission('customers:view')) {
      masterDataChildren.push({
        key: '/customers',
        icon: <ContactsOutlined />,
        label: '客户管理',
      });
    }

    if (hasPermission('products:view')) {
      masterDataChildren.push({
        key: '/products',
        icon: <AppstoreOutlined />,
        label: '商品管理',
      });
    }


    if (masterDataChildren.length > 0) {
      systemItems.push({
        key: 'masterData',
        icon: <FolderOutlined />,
        label: '主数据',
        children: masterDataChildren,
        popupClassName: menuPopupClassName,
      });
    }

    // ════════════════════════════════════════════
    // ⚙️ 系统管理（折叠分组）
    // ════════════════════════════════════════════
    const systemChildren: MenuProps['items'] = [];

    if (hasPermission('settings:view')) {
      systemChildren.push({
        key: '/settings',
        icon: <SettingOutlined />,
        label: '设置与偏好',
      });
    }

    if (hasPermission('database:manage')) {
      systemChildren.push({
        key: '/database',
        icon: <DatabaseOutlined />,
        label: '备份与恢复',
      });
    }

    if (hasPermission('logs:view')) {
      systemChildren.push({
        key: '/logs',
        icon: <FileTextOutlined />,
        label: '系统日志',
      });
    }

    if (systemChildren.length > 0) {
      systemItems.push({
        key: 'systemManage',
        icon: <SettingOutlined />,
        label: '系统管理',
        children: systemChildren,
        popupClassName: menuPopupClassName,
      });
    }

    // ════════════════════════════════════════════
    // ❓ 帮助区域
    // ════════════════════════════════════════════
    const items: MenuProps['items'] = [{
      type: 'group', key: 'workspace-section', label: '日常工作',
      className: 'sidebar-menu-section', children: workbenchItems,
    }];
    if (businessItems.length) {
      items.push({
        type: 'group', key: 'business-section', label: '业务办理',
        className: 'sidebar-menu-section', children: businessItems,
      });
    }
    if (systemItems.length) {
      items.push({
        type: 'group', key: 'system-section', label: '资料与系统',
        className: 'sidebar-menu-section', children: systemItems,
      });
    }
    items.push({ type: 'divider' });

    items.push({
      key: '/help',
      icon: <InfoCircleOutlined />,
      label: '帮助',
    });

    return items;
  }, [canViewFinance, canViewPending, compactBrand, hasPermission, todoCount, menuPopupClassName]);

  const handleMenuClick = ({ key }: { key: string }) => {
    if (key.startsWith('/')) {
      navigate(key);
      // 移动端点击菜单后关闭抽屉
      if (isMobile) {
        setMobileMenuVisible(false);
      }
    }
  };

  const handleOpenChange = (keys: string[]) => {
    setOpenKeys(keys);
  };

  const handleLogout = () => {
    modal.confirm({
      title: '确认退出',
      content: '确定要退出登录吗？',
      okText: '确定',
      cancelText: '取消',
      onOk: async () => {
        await logoutSession();
        logout();
        message.success('已退出登录');
        navigate('/login');
      },
    });
  };

  const handleChangePassword = async (values: { oldPassword: string; newPassword: string; confirmPassword: string }) => {
    if (values.newPassword !== values.confirmPassword) {
      message.error('两次输入的新密码不一致');
      return;
    }

    setPasswordLoading(true);
    try {
      const res = await changePassword({
        oldPassword: values.oldPassword,
        newPassword: values.newPassword,
      });
      if (res.success) {
        message.success('密码修改成功');
        setPasswordModalVisible(false);
        passwordForm.resetFields();
      } else {
        message.error(res.message || '修改失败');
      }
    } catch (error: unknown) {
      const err = error as { response?: { data?: { message?: string } } };
      message.error(err?.response?.data?.message || '修改失败');
    } finally {
      setPasswordLoading(false);
    }
  };

  const userMenuItems = [
    {
      key: 'userInfo',
      label: (
        <div style={{ padding: '8px 0' }}>
          <div style={{ fontWeight: 'bold', marginBottom: 4 }}>
            {user?.realName || user?.username}
          </div>
          <Tag color={roleColors[user?.role || 'staff']}>
            {getRoleLabel(user?.role || 'staff')}
          </Tag>
        </div>
      ),
      disabled: true,
    },
    { type: 'divider' as const },
    {
      key: 'preferences',
      icon: <SettingOutlined />,
      label: '偏好设置',
    },
    {
      key: 'changePassword',
      icon: <KeyOutlined />,
      label: '修改密码',
    },

    {
      type: 'divider' as const,
    },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: '退出登录',
      danger: true,
    },
  ];

  // 处理用户菜单点击事件
  const handleUserMenuClick = ({ key }: { key: string }) => {
    setUserMenuVisible(false);
    if (key === 'changePassword') {
      setPasswordModalVisible(true);
    } else if (key === 'preferences') {
      navigate(hasPermission('settings:view') ? '/settings?section=preferences' : '/preferences');
    } else if (key === 'logout') {
      handleLogout();
    }
  };

  const configuredSystemName = (systemName ?? '').trim();
  const displaySystemName = !configuredSystemName || ['进销存系统', 'SmartJXC 智能进销存', 'SmartJXC 智能进销存系统'].includes(configuredSystemName) ? desktopBranding.productName : configuredSystemName;
  const brandSubtitle = '单机管理 · 本地保存';
  const { menuScrollRef } = useSidebarIndicator({
    selectedKey: getSelectedKeys()[0],
    collapsed: compactBrand,
    mobileOpen: mobileMenuVisible,
    isMobile,
    openKeys,
    themeKey: sidebarTheme,
  });
  // 所有后台路由默认接入，新增页面无需补主题白名单。
  const contentClassName = 'management-unified-theme';

  const renderContent = (pageLocation: Location) => {
    // 使用缓存页自身的路径，切换标签时各模块主题保持稳定。
    const moduleName = pageLocation.pathname.split('/')[1];
    const refinedModule = [
      'purchase', 'stock', 'finance', 'quotes', 'deliveries',
      'customers', 'suppliers',
      'products', 'categories', 'todo', 'settings', 'preferences',
      'database', 'logs', 'guide', 'about', 'help',
    ].includes(moduleName) || /^\/sales\/(create|report|reconciliation)\/?$/.test(pageLocation.pathname);
    const page = typeof children === 'function' ? children(pageLocation) : children;
    return (
      <Content className={contentClassName} style={{
        margin: '24px 16px',
        padding: 24,
        minHeight: 280,
        background: colorBgContainer,
        borderRadius: borderRadiusLG,
        overflow: 'auto',
      }}>
        <ManagementTheme>
          {refinedModule ? (
            <RefinedWorkspace className={`refined-module-workspace refined-module-${moduleName}`}>{page}</RefinedWorkspace>
          ) : page}
        </ManagementTheme>
      </Content>
    );
  };

  // 渲染菜单内容
  const renderMenuContent = () => (
    <div className={`sidebar-surface ${sidebarThemeClass}`}>
      <div className={`sidebar-brand-header${compactBrand ? ' is-compact' : ''}`}>
        <div className={`sidebar-brand${compactBrand ? ' sidebar-brand--collapsed' : ''}`} title={displaySystemName}>
          <img className="sidebar-brand__monogram" src="/about-visuals/brand-logo.svg" alt="" />
          <div className="sidebar-brand__text" aria-hidden={compactBrand}>
            <div className="sidebar-brand__title">{displaySystemName}</div>
            <div className="sidebar-brand__subtitle">{brandSubtitle}</div>
          </div>
        </div>
        {isMobile && (
          <button
            type="button"
            className="sidebar-drawer-close"
            aria-label="关闭导航菜单"
            onClick={() => setMobileMenuVisible(false)}
          >
            <CloseOutlined aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 菜单区域 - 可滚动 */}
      <div className="sidebar-menu-scroll" ref={menuScrollRef}>
        <span className="sidebar-active-indicator" aria-hidden="true" />
        <Menu
          id="system-sidebar-menu"
          aria-label="系统导航"
          className="sidebar-menu"
          inlineCollapsed={compactBrand}
          theme={sidebarTheme === 'light' ? 'light' : 'dark'}
          mode="inline"
          selectedKeys={getSelectedKeys()}
          openKeys={openKeys}
          onOpenChange={handleOpenChange}
          items={menuItems}
          onClick={handleMenuClick}
          style={{
            background: 'transparent',
            borderRight: 0,
          }}
        />
      </div>
    </div>
  );

  return (
    <Layout ref={layoutRef} className={`main-layout ${sidebarThemeClass}`} data-sidebar-motion={shouldReduceMotion ? 'reduce' : 'normal'} style={{ minHeight: '100vh' }}>
      {/* 移动端抽屉菜单 */}
      {isMobile ? (
        <Drawer
          rootClassName={`sidebar-drawer ${sidebarThemeClass}${shouldReduceMotion ? ' sidebar-motion-reduced' : ''}`}
          aria-label="系统导航"
          placement="left"
          closable={false}
          onClose={() => setMobileMenuVisible(false)}
          open={mobileMenuVisible}
          width={260}
          styles={{
            body: {
              padding: 0,
              background: 'var(--sidebar-surface-bg)',
            }
          }}
        >
          {renderMenuContent()}
        </Drawer>
      ) : (
        <Sider
          trigger={null}
          collapsible
          collapsed={collapsed}
          width={240}
          collapsedWidth={72}
          className="sidebar-sider"
          aria-label="系统导航"
          style={{
            overflow: 'hidden',
            height: '100vh',
            position: 'fixed',
            left: 0,
            top: 0,
            bottom: 0,
            background: 'var(--sidebar-surface-bg)',
            borderRight: 'none',
            zIndex: 100,
          }}
        >
          {renderMenuContent()}
        </Sider>
      )}
      <Layout className="sidebar-content-layout" style={{ marginLeft: isMobile ? 0 : (collapsed ? 72 : 240) }}>
        <Header style={{
          padding: isMobile ? '0 12px' : '0 24px',
          background: colorBgContainer,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          position: 'sticky',
          top: 0,
          zIndex: 11,
          boxShadow: 'none',
          borderBottom: '1px solid #e7e9ed',
        }}>
          <button
            type="button"
            className="sidebar-toggle"
            aria-label={isMobile ? (mobileMenuVisible ? '关闭导航菜单' : '展开导航菜单') : (collapsed ? '展开侧边栏' : '收起侧边栏')}
            aria-expanded={isMobile ? mobileMenuVisible : !collapsed}
            aria-controls="system-sidebar-menu"
            onClick={() => {
              if (isMobile) {
                setMobileMenuVisible(!mobileMenuVisible);
              } else {
                updateCollapsedState(!collapsed);
              }
            }}
          >
            <span aria-hidden="true">
              {isMobile ? <MenuUnfoldOutlined /> : (collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />)}
            </span>
          </button>
          <Space size={isMobile ? 4 : 12}>
          {canViewPending ? <PendingApprovalModal /> : null}
          <Dropdown
            placement="bottomRight"
            trigger={['click']}
            open={userMenuVisible}
            onOpenChange={setUserMenuVisible}
            menu={{
              items: userMenuItems,
              onClick: handleUserMenuClick,
            }}
          >
            <button
              type="button"
              className="header-user-menu"
              aria-label="用户菜单"
              aria-haspopup="menu"
              aria-expanded={userMenuVisible}
            >
              <Avatar className="header-user-menu__avatar" icon={<UserOutlined />} size={36} aria-hidden="true" />
              <span className="header-user-menu__identity">
                <span className="header-user-menu__name">
                  {user?.realName || user?.username || '用户'}
                </span>
                <span className="header-user-menu__role">{getRoleLabel(user?.role || 'staff')}</span>
              </span>
              <DownOutlined className="header-user-menu__chevron" aria-hidden="true" />
            </button>
          </Dropdown>
          </Space>
        </Header>
        {tabRoutes ? <WorkspaceTabs routes={tabRoutes} onRefresh={() => setTodoRefreshRevision(revision => revision + 1)}>{renderContent}</WorkspaceTabs> : renderContent(location)}
      </Layout>

      {/* 修改密码弹窗 */}
      <Modal
        title="修改密码"
        open={passwordModalVisible}
        onCancel={() => {
          setPasswordModalVisible(false);
          passwordForm.resetFields();
        }}
        footer={null}
        destroyOnClose
      >
        <Form
          form={passwordForm}
          layout="vertical"
          onFinish={handleChangePassword}
          style={{ marginTop: 16 }}
        >
          <Form.Item
            name="oldPassword"
            label="原密码"
            rules={[{ required: true, message: '请输入原密码' }]}
          >
            <Input.Password placeholder="请输入原密码" />
          </Form.Item>
          <Form.Item
            name="newPassword"
            label="新密码"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 6, message: '密码长度不能少于6位' },
            ]}
          >
            <Input.Password placeholder="请输入新密码（至少6位）" />
          </Form.Item>
          <Form.Item
            name="confirmPassword"
            label="确认新密码"
            dependencies={['newPassword']}
            rules={[
              { required: true, message: '请确认新密码' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue('newPassword') === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error('两次输入的密码不一致'));
                },
              }),
            ]}
          >
            <Input.Password placeholder="请再次输入新密码" />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
            <Space>
              <button
                type="button"
                className="ant-btn"
                onClick={() => {
                  setPasswordModalVisible(false);
                  passwordForm.resetFields();
                }}
              >
                取消
              </button>
              <button
                type="submit"
                className="ant-btn ant-btn-primary"
                disabled={passwordLoading}
              >
                {passwordLoading ? '提交中...' : '确认修改'}
              </button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

    </Layout>
  );
};

export default MainLayout;
