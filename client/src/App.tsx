import { PreferenceHomeRedirect } from './components/PreferenceHomeRedirect';
import React, { Suspense, useEffect, useRef } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ConfigProvider, Result, Button, Spin } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { MotionConfig } from 'framer-motion';
import { useInterfaceMotion } from './hooks/useInterfaceMotion';
import './styles/interfaceMotion.css';
import './components/Workspace/ManagementTheme.css';
import './components/Workspace/ManagementWorkspace.css';
import './components/Workspace/ManagementPolish.css';
import MainLayout from './components/Layout/MainLayout';
import Login from './pages/Login';
import { useUserStore, type UserRole } from './stores/userStore';
import { useUserPreferenceStore } from './stores/userPreferenceStore';
import { resolvePostLoginPath } from './utils/authRedirect';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { ErrorBoundary } from './components/ErrorBoundary';

const DashboardPage = lazyWithRetry(() => import('./pages/Dashboard'), './pages/Dashboard');
const SimpleDashboardPage = lazyWithRetry(() => import('./pages/Dashboard/Simple'), './pages/Dashboard/Simple');
const ProductsPage = lazyWithRetry(() => import('./pages/Products'), './pages/Products');
const SuppliersPage = lazyWithRetry(() => import('./pages/Suppliers'), './pages/Suppliers');
const CustomersPage = lazyWithRetry(() => import('./pages/Customers'), './pages/Customers');
const PurchaseListPage = lazyWithRetry(() => import('./pages/Purchase'), './pages/Purchase');
const PurchaseCreatePage = lazyWithRetry(() => import('./pages/Purchase/Create'), './pages/Purchase/Create');
const PurchaseDetailPage = lazyWithRetry(() => import('./pages/Purchase/Detail'), './pages/Purchase/Detail');
const PurchaseReportPage = lazyWithRetry(() => import('./pages/Purchase/Report'), './pages/Purchase/Report');
const SalesListPage = lazyWithRetry(() => import('./pages/Sales'), './pages/Sales');
const SalesCreatePage = lazyWithRetry(() => import('./pages/Sales/Create'), './pages/Sales/Create');
const SalesDetailPage = lazyWithRetry(() => import('./pages/Sales/Detail'), './pages/Sales/Detail');
const SalesReportPage = lazyWithRetry(() => import('./pages/Sales/Report'), './pages/Sales/Report');
const SalesReconciliationPage = lazyWithRetry(() => import('./pages/Sales/Reconciliation'), './pages/Sales/Reconciliation');
const QuoteListPage = lazyWithRetry(() => import('./pages/Quotes'), './pages/Quotes');
const QuoteCreatePage = lazyWithRetry(() => import('./pages/Quotes/Create'), './pages/Quotes/Create');
const QuoteDetailPage = lazyWithRetry(() => import('./pages/Quotes/Detail'), './pages/Quotes/Detail');
const DeliveryListPage = lazyWithRetry(() => import('./pages/Delivery'), './pages/Delivery');
const DeliveryCreatePage = lazyWithRetry(() => import('./pages/Delivery/Create'), './pages/Delivery/Create');
const DeliveryDetailPage = lazyWithRetry(() => import('./pages/Delivery/Detail'), './pages/Delivery/Detail');
const StockPage = lazyWithRetry(() => import('./pages/Stock'), './pages/Stock');
const FinancePage = lazyWithRetry(() => import('./pages/Finance'), './pages/Finance');
const DatabaseManagementPage = lazyWithRetry(() => import('./pages/Database'), './pages/Database');
const LogManagementPage = lazyWithRetry(() => import('./pages/Logs'), './pages/Logs');
const SettingsPage = lazyWithRetry(() => import('./pages/Settings'), './pages/Settings');
const HelpPage = lazyWithRetry(() => import('./pages/Help'), './pages/Help');
const TodoPage = lazyWithRetry(() => import('./pages/Todo'), './pages/Todo');

const routeLoadingFallback = (
  <div
    style={{
      minHeight: '320px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '32px 16px',
    }}
  >
    <Spin size="large" tip="页面加载中..." />
  </div>
);

const DashboardSwitcher: React.FC = () => {
  return <SimpleDashboardPage />;
};

interface RouteConfig {
  path: string;
  title: string;
  element: React.ReactNode;
  roles?: UserRole[];
  permission?: string;
}

const AuthGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const token = useUserStore((state) => state.token);
  const location = useLocation();

  if (!token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
};

interface RoleGuardProps {
  children: React.ReactNode;
  roles?: UserRole[];
  permission?: string;
}

const RoleGuard: React.FC<RoleGuardProps> = ({ children, roles, permission }) => {
  const { hasPermission, hasRole } = useUserStore();
  const missingPermission = permission ? !hasPermission(permission) : false;
  const missingRole = roles && roles.length > 0 ? !hasRole(roles) : false;

  if (missingPermission) {
    return (
      <Result
        status="403"
        title="403"
        subTitle="抱歉，您没有执行此操作的权限"
        extra={<Button type="primary" onClick={() => window.history.back()}>返回上一页</Button>}
      />
    );
  }

  if (missingRole) {
    return (
      <Result
        status="403"
        title="403"
        subTitle="抱歉，您没有访问此页面的权限"
        extra={<Button type="primary" onClick={() => window.history.back()}>返回上一页</Button>}
      />
    );
  }

  return <>{children}</>;
};

const ProtectedRoute: React.FC<{ children: React.ReactNode; roles?: UserRole[]; permission?: string }> = ({ children, roles, permission }) => {
  return (
    <AuthGuard>
      <RoleGuard roles={roles} permission={permission}>
        {children}
      </RoleGuard>
    </AuthGuard>
  );
};

const GuestRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const token = useUserStore((state) => state.token);
  const location = useLocation();
  const resolvedPreferences = useUserPreferenceStore((state) => state.resolvedPreferences);
  const defaultHomePage = resolvedPreferences.layout?.defaultHomePage || '/dashboard';

  if (token) {
    const from = resolvePostLoginPath(
      location.state as { from?: { pathname?: string | null } } | null | undefined,
      defaultHomePage,
    );
    return <PreferenceHomeRedirect to={from} />;
  }

  return <>{children}</>;
};

const NotFound: React.FC = () => (
  <Result
    status="404"
    title="404"
    subTitle="抱歉，您访问的页面不存在"
    extra={<Button type="primary" onClick={() => { window.location.href = '/'; }}>返回首页</Button>}
  />
);

const routeConfigs: RouteConfig[] = [
  { path: 'dashboard', title: '工作台', element: <DashboardSwitcher /> },
  { path: 'dashboard/report', title: '经营概览', element: <DashboardPage />, permission: 'dashboard:view' },
  { path: 'todo', title: '待办事项', element: <TodoPage />, permission: 'pending:view' },
  { path: 'products', title: '商品管理', element: <ProductsPage />, permission: 'products:view' },
  { path: 'categories', title: '商品分类', element: <ProductsPage openCategoryManager />, permission: 'categories:view' },
  { path: 'suppliers', title: '供应商管理', element: <SuppliersPage />, permission: 'suppliers:view' },
  { path: 'customers', title: '客户管理', element: <CustomersPage />, permission: 'customers:view' },
  { path: 'purchase', title: '采购管理', element: <PurchaseListPage />, permission: 'purchases:view' },
  { path: 'purchase/create', title: '新建采购单', element: <PurchaseCreatePage />, permission: 'purchases:create' },
  { path: 'purchase/report', title: '采购报表', element: <PurchaseReportPage />, permission: 'purchases:report' },
  { path: 'purchase/:id', title: '采购详情', element: <PurchaseDetailPage />, permission: 'purchases:view' },
  { path: 'sales', title: '销售管理', element: <SalesListPage />, permission: 'sales:view' },
  { path: 'sales/create', title: '新建销售单', element: <SalesCreatePage />, permission: 'sales:create' },
  { path: 'sales/report', title: '销售报表', element: <SalesReportPage />, permission: 'sales:report' },
  { path: 'sales/reconciliation', title: '销售对账', element: <SalesReconciliationPage />, permission: 'sales:view' },
  { path: 'sales/:id', title: '销售详情', element: <SalesDetailPage />, permission: 'sales:view' },
  { path: 'quotes', title: '报价管理', element: <QuoteListPage />, permission: 'quotes:view' },
  { path: 'quotes/create', title: '新建报价单', element: <QuoteCreatePage />, permission: 'quotes:create' },
  { path: 'quotes/edit/:id', title: '编辑报价单', element: <QuoteCreatePage />, permission: 'quotes:edit' },
  { path: 'quotes/:id', title: '报价详情', element: <QuoteDetailPage />, permission: 'quotes:view' },
  { path: 'deliveries', title: '送货管理', element: <DeliveryListPage />, permission: 'sales:view' },
  { path: 'deliveries/create', title: '新建送货单', element: <DeliveryCreatePage />, permission: 'sales:edit' },
  { path: 'deliveries/:id', title: '送货详情', element: <DeliveryDetailPage />, permission: 'sales:view' },
  { path: 'stock', title: '库存管理', element: <StockPage />, permission: 'stock:view' },
  { path: 'finance', title: '财务管理', element: <FinancePage /> },
  { path: 'settings', title: '设置与偏好', element: <SettingsPage />, permission: 'settings:view' },
  { path: 'preferences', title: '设置与偏好', element: <SettingsPage initialSection="preferences" /> },
  { path: 'database', title: '备份与恢复', element: <DatabaseManagementPage />, permission: 'database:manage' },
  { path: 'logs', title: '系统日志', element: <LogManagementPage />, permission: 'logs:view' },
  { path: 'help', title: '帮助', element: <HelpPage /> },
  { path: 'guide', title: '使用指南', element: <Navigate to="/help?section=guide" replace /> },
  { path: 'about', title: '关于应用', element: <Navigate to="/help?section=about" replace /> },
];

function App() {
  const location = useLocation();
  const shouldReduceMotion = useInterfaceMotion();
  const token = useUserStore((state) => state.token);
  const fetchPreferences = useUserPreferenceStore((state) => state.fetchPreferences);
  const resolvedPreferences = useUserPreferenceStore((state) => state.resolvedPreferences);
  const preferenceUserId = useUserStore((state) => state.user?.id);
  const preferenceSessionRevision = useUserStore((state) => state.aiSessionRevision);
  const hasSyncedPreferencesRef = useRef<string | null>(null);

  const defaultHomePage = resolvedPreferences.layout?.defaultHomePage || '/dashboard';
  const contentDensity = resolvedPreferences.layout.contentDensity || 'standard';
  const fontScale = resolvedPreferences.accessibility.fontScale || 1;
  const highContrastMode = resolvedPreferences.accessibility.highContrastMode === true;

  useEffect(() => {
    if (!token || !preferenceUserId) {
      hasSyncedPreferencesRef.current = null;
      return;
    }

    const sessionKey = `${preferenceUserId}:${preferenceSessionRevision}`;
    if (hasSyncedPreferencesRef.current === sessionKey) {
      return;
    }

    hasSyncedPreferencesRef.current = sessionKey;
    void fetchPreferences();
  }, [fetchPreferences, token, preferenceUserId, preferenceSessionRevision]);

  useEffect(() => {
    document.documentElement.style.setProperty('--app-font-scale', String(fontScale));
    document.documentElement.dataset.contrastMode = highContrastMode ? 'high' : 'standard';
    document.documentElement.dataset.contentDensity = contentDensity;
    document.documentElement.dataset.reduceMotion = shouldReduceMotion ? 'reduce' : 'normal';
  }, [contentDensity, fontScale, highContrastMode, shouldReduceMotion]);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          motion: !shouldReduceMotion,
          colorPrimary: '#003a8c',
          colorPrimaryHover: '#002c6b',
          colorPrimaryActive: '#001f4d',
          colorSuccess: '#52c41a',
          colorWarning: '#faad14',
          colorError: '#ff4d4f',
          colorInfo: '#1890ff',
          colorText: '#1f1f1f',
          colorTextSecondary: '#434343',
          colorTextTertiary: '#8c8c8c',
          colorBgContainer: '#ffffff',
          colorBgLayout: '#f0f2f5',
          colorBorder: '#d9d9d9',
          colorBorderSecondary: '#f0f0f0',
          borderRadius: 12,
          borderRadiusLG: 12,
          borderRadiusSM: 8,
          fontSize: 14 * fontScale,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif',
        },
        components: {
          Button: {
            borderRadius: 8,
            controlHeight: 40,
            controlHeightLG: 48,
            controlHeightSM: 32,
          },
          Card: {
            borderRadiusLG: 12,
            paddingLG: 24,
          },
          Table: {
            borderRadius: 12,
            borderRadiusLG: 12,
          },
          Input: {
            borderRadius: 8,
            controlHeight: 40,
          },
          Select: {
            borderRadius: 8,
            controlHeight: 40,
          },
        },
      }}
    >
      <MotionConfig reducedMotion={shouldReduceMotion ? 'always' : 'never'}>
      <ErrorBoundary resetKey={location.key}>
        <Routes>
          <Route path="/customer-login" element={<NotFound />} />
          <Route path="/customer-portal/*" element={<NotFound />} />
          <Route
            path="/login"
            element={
              <GuestRoute>
                <Suspense fallback={routeLoadingFallback}>
                  <Login />
                </Suspense>
              </GuestRoute>
            }
          />
          <Route
            path="/*"
            element={
              <ProtectedRoute>
                <MainLayout key={`${preferenceUserId}:${preferenceSessionRevision}`} tabRoutes={routeConfigs}>
                  {pageLocation => <Suspense fallback={routeLoadingFallback}>
                    <Routes location={pageLocation}>
                      <Route index element={<PreferenceHomeRedirect to={defaultHomePage} />} />
                      {routeConfigs.map((config) => (
                        <Route
                          key={config.path}
                          path={config.path}
                          element={
                            <RoleGuard roles={config.roles} permission={config.permission}>
                              {config.element}
                            </RoleGuard>
                          }
                        />
                      ))}
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                  </Suspense>}
                </MainLayout>
              </ProtectedRoute>
            }
          />
        </Routes>
      </ErrorBoundary>
      </MotionConfig>
    </ConfigProvider>
  );
}

export default App;
