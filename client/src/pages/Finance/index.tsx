import React, { Suspense, useEffect, useMemo } from 'react';
import { Result, Skeleton, Tabs } from 'antd';
import { useSearchParams } from 'react-router-dom';
import {
  DollarOutlined,
  WalletOutlined,
  SwapOutlined,
  BarChartOutlined,
  AuditOutlined
} from '@ant-design/icons';
import { useUserStore } from '../../stores/userStore';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import './FinanceWorkspace.css';

const Receivable = lazyWithRetry(() => import('./Receivable'), './Receivable');
const Payable = lazyWithRetry(() => import('./Payable'), './Payable');
const FinanceLogs = lazyWithRetry(() => import('./Logs'), './Logs');
const FinanceReport = lazyWithRetry(() => import('./Report'), './Report');
const OrderProfit = lazyWithRetry(() => import('./OrderProfit'), './OrderProfit');
const Reconciliation = lazyWithRetry(() => import('./Reconciliation'), './Reconciliation');

const tabLoadingFallback = (
  <section aria-busy="true" aria-label="正在载入财务页面" style={{ minHeight: 240, padding: '16px 0' }}>
    <p role="status" style={{ color: 'var(--text-secondary)', margin: '0 0 20px' }}>正在载入财务页面…</p>
    <div aria-hidden="true"><Skeleton paragraph={{ rows: 4 }} /></div>
  </section>
);

const Finance: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasPermission, hasRole } = useUserStore();
  const activeTab = searchParams.get('tab') || 'receivable';
  const canViewFinance = hasRole(['admin', 'manager']) && hasPermission('finance:view');

  const tabConfigs = useMemo(() => [
    {
      key: 'receivable',
      visible: canViewFinance,
      label: (
        <span>
          <DollarOutlined />
          收款管理
        </span>
      ),
      children: activeTab === 'receivable' ? (
        <div className="finance-tab-page finance-tab-receivable">
          <Suspense fallback={tabLoadingFallback}><Receivable /></Suspense>
        </div>
      ) : null,
    },
    {
      key: 'payable',
      visible: canViewFinance,
      label: (
        <span>
          <WalletOutlined />
          付款管理
        </span>
      ),
      children: activeTab === 'payable' ? (
        <div className="finance-tab-page finance-tab-payable">
          <Suspense fallback={tabLoadingFallback}><Payable /></Suspense>
        </div>
      ) : null,
    },
    {
      key: 'order-profit',
      visible: canViewFinance,
      label: (
        <span>
          <BarChartOutlined />
          订单利润表
        </span>
      ),
      children: activeTab === 'order-profit' ? (
        <div className="finance-tab-page finance-tab-order-profit">
          <header className="management-page-heading">
            <h1>订单利润表</h1><p>查看订单成本归集、毛利润与利润趋势。</p>
          </header>
          <Suspense fallback={tabLoadingFallback}><OrderProfit /></Suspense>
        </div>
      ) : null,
    },
    {
      key: 'reconciliation',
      visible: canViewFinance,
      label: (
        <span>
          <AuditOutlined />
          对账报告
        </span>
      ),
      children: activeTab === 'reconciliation' ? (
        <div className="finance-tab-page finance-tab-reconciliation">
          <Suspense fallback={tabLoadingFallback}><Reconciliation /></Suspense>
        </div>
      ) : null,
    },
    {
      key: 'logs',
      visible: canViewFinance,
      label: (
        <span>
          <SwapOutlined />
          财务流水
        </span>
      ),
      children: activeTab === 'logs' ? (
        <div className="finance-tab-page finance-tab-logs">
          <header className="management-page-heading">
            <h1>财务流水</h1><p>查看收付往来记录与关联单据。</p>
          </header>
          <Suspense fallback={tabLoadingFallback}><FinanceLogs /></Suspense>
        </div>
      ) : null,
    },
    {
      key: 'report',
      visible: canViewFinance,
      label: (
        <span>
          <BarChartOutlined />
          财务报表
        </span>
      ),
      children: activeTab === 'report' ? (
        <div className="finance-tab-page finance-tab-report">
          <Suspense fallback={tabLoadingFallback}><FinanceReport /></Suspense>
        </div>
      ) : null,
    },
  ], [activeTab, canViewFinance]);

  const visibleItems = useMemo(
    () => tabConfigs.filter((item) => item.visible),
    [tabConfigs],
  );
  const fallbackTab = visibleItems[0]?.key;
  const safeActiveTab = visibleItems.some((item) => item.key === activeTab)
    ? activeTab
    : fallbackTab;

  useEffect(() => {
    if (safeActiveTab && safeActiveTab !== activeTab) {
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', safeActiveTab);
        return next;
      }, { replace: true });
    }
  }, [activeTab, safeActiveTab, setSearchParams]);

  if (!safeActiveTab) {
    return (
      <Result
        status="403"
        title="无可访问页签"
        subTitle="当前账号没有可访问的财务子模块权限"
      />
    );
  }

  return (
    <div className="finance-workspace">
      <Tabs
        className="management-section-tabs finance-section-tabs"
        activeKey={safeActiveTab}
        items={visibleItems}
        destroyOnHidden
        onChange={(key) => setSearchParams({ tab: key }, { replace: true })}
      />
    </div>
  );
};

export default Finance;
