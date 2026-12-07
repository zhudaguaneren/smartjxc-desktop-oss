import { useWorkspacePageActive } from '../../components/Layout/workspaceActivity';
import { useDeferredRefresh } from '../../hooks/useDeferredRefresh';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Col, Row, Segmented, Skeleton, Alert, Table, Tag, Typography } from 'antd';
import type { TableProps } from 'antd';
import { dashboardService } from '../../services/dashboard';
import { TrendChart } from '../../components/TrendChart';
import { CategoryPieChart } from '../../components/CategoryPieChart';
import { BarChart } from '../../components/BarChart';
import {
  Clock3,
  CreditCard,
  Package,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import dayjs from 'dayjs';
import { useSettingsStore } from '../../stores/settingsStore';
import { clientLogger } from '../../utils/logger';
import {
  CATEGORY_COLORS,
  DashboardEmptyState,
  DashboardPanel,
  KPICard,
  MetricCard,
  TableCellStack,
  TIME_RANGE_OPTIONS,
  buildTrendBadge,
  formatCount,
  formatCurrency,
  getProfitMargin,
  getProfitPresentation,
  getStatusConfig,
  type DashboardData,
  type RecentOrderCustomer,
  type RecentOrderItem,
  type StockWarningItem,
} from './dashboardSupport';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { RefinedWorkspace } from '../../components/Workspace/RefinedWorkspace';
import { AnimatedNumber } from '../../components/Workspace/AnimatedNumber';
import './Dashboard.css';

const { Text } = Typography;
const dashboardDateFormatter = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' });

function Dashboard() {
  const navigate = useNavigate();
  const { enableStockWarning } = useSettingsStore();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<DashboardData | null>(null);
  const [timeRange, setTimeRange] = useState(30);
  const [currentTime, setCurrentTime] = useState(dayjs());
  const [lastSyncedAt, setLastSyncedAt] = useState<dayjs.Dayjs | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadedTimeRange, setLoadedTimeRange] = useState(30);
  const latestRequest = useLatestRequest();
  const isPageActive = useWorkspacePageActive();
  const lastLoadedDateRef = useRef(dayjs().format('YYYY-MM-DD'));

  const loadData = useCallback(async (signal: AbortSignal) => {
    if (signal.aborted) return;
    setLoading(true);
    const result = await latestRequest.run(async () => {
      const stockWarningsPromise = enableStockWarning
        ? dashboardService.getStockWarnings(signal)
        : Promise.resolve([]);
      const [stats, salesTrend, categorySales, topProducts, stockWarnings, recentSales, topCustomers] = await Promise.all([
        dashboardService.getStats(signal),
        dashboardService.getSalesTrend(timeRange, signal),
        dashboardService.getCategorySales(timeRange, signal),
        dashboardService.getTopProducts(timeRange, signal),
        stockWarningsPromise,
        dashboardService.getRecentSales(signal),
        dashboardService.getTopCustomers(timeRange, signal),
      ]);

      return {
        stats,
        salesTrend,
        categorySales,
        topProducts,
        stockWarnings,
        topCustomers,
        recentOrders: recentSales,
      };
    }, (nextData) => {
      if (signal.aborted) return;
      setData(nextData);
      setLastSyncedAt(dayjs());
      setLoadedTimeRange(timeRange);
      setLoadFailed(false);
    }, (error) => {
      if (signal.aborted) return;
      setLoadFailed(true);
      clientLogger.error('加载仪表盘数据失败:', error);
    });
    if (result.isLatest && !signal.aborted) setLoading(false);
  }, [enableStockWarning, timeRange, latestRequest]);

  const requestRefresh = useDeferredRefresh(loadData, isPageActive);

  useEffect(() => {
    if (isPageActive) setCurrentTime(dayjs());
    lastLoadedDateRef.current = dayjs().format('YYYY-MM-DD');

    const clockTimer = isPageActive ? setInterval(() => {
      setCurrentTime(dayjs());
    }, 60000) : null;

    let midnightTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleMidnightRefresh = () => {
      const now = dayjs();
      const nextMidnight = now.add(1, 'day').startOf('day');
      const delay = Math.max(1, nextMidnight.diff(now, 'millisecond'));

      midnightTimer = setTimeout(() => {
        const currentDate = dayjs().format('YYYY-MM-DD');
        if (currentDate !== lastLoadedDateRef.current) {
          lastLoadedDateRef.current = currentDate;
          setCurrentTime(dayjs());
          requestRefresh();
        }
        scheduleMidnightRefresh();
      }, delay);
    };

    if (isPageActive) scheduleMidnightRefresh();

    return () => {
      if (clockTimer) clearInterval(clockTimer);
      if (midnightTimer) {
        clearTimeout(midnightTimer);
      }
    };
  }, [isPageActive, requestRefresh]);

  const profitMargin = useMemo(() => {
    if (!data) {
      return undefined;
    }
    return getProfitMargin(data.stats);
  }, [data]);

  const visibleWarningCount = enableStockWarning ? data?.stats.warningCount ?? 0 : 0;
  const visibleStockWarnings = enableStockWarning ? data?.stockWarnings ?? [] : [];

  const overviewNarrative = useMemo(() => {
    if (!data) {
      return '';
    }

    const growthLine =
      data.stats.salesGrowth == null
        ? '今日经营走势保持平稳'
        : data.stats.salesGrowth >= 0
          ? `今日销售较昨日提升 ${data.stats.salesGrowth.toFixed(1)}%`
          : `今日销售较昨日回落 ${Math.abs(data.stats.salesGrowth).toFixed(1)}%`;

    const marginLine = profitMargin != null ? `毛利率 ${profitMargin.toFixed(1)}%` : '利润率仍需继续观察';

    if (!enableStockWarning) {
      return `${growthLine}，${marginLine}，库存预警提示当前已关闭。`;
    }

    return `${growthLine}，${marginLine}，当前有 ${formatCount(visibleWarningCount)} 项库存预警需要优先跟进。`;
  }, [data, enableStockWarning, profitMargin, visibleWarningCount]);

  const trendSummary = useMemo(() => {
    if (!data) {
      return [];
    }

    const totalSales = data.salesTrend.reduce((sum, item) => sum + Number(item.sales || 0), 0);
    const totalPurchase = data.salesTrend.reduce((sum, item) => sum + Number(item.purchase || 0), 0);
    const totalProfit = data.salesTrend.reduce((sum, item) => sum + Number(item.profit || 0), 0);
    const margin = totalSales > 0 ? Number(((totalProfit / totalSales) * 100).toFixed(1)) : 0;

    return [
      { label: '销售额', value: formatCurrency(totalSales), hint: `口径：近 ${loadedTimeRange} 天` },
      { label: '采购额', value: formatCurrency(totalPurchase), hint: `口径：近 ${loadedTimeRange} 天` },
      { label: '毛利额', value: formatCurrency(totalProfit), hint: `毛利率 ${margin.toFixed(1)}%` },
    ];
  }, [data, loadedTimeRange]);

  const categoryBreakdown = useMemo(() => {
    if (!data?.categorySales?.length) {
      return [];
    }

    const normalized = data.categorySales
      .map((item) => ({
        name: item.name,
        amount: Number(item.value ?? item.total_amount ?? 0),
      }))
      .sort((left, right) => right.amount - left.amount);

    const totalAmount = normalized.reduce((sum, item) => sum + item.amount, 0);

    return normalized.map((item, index) => ({
      ...item,
      color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
      share: totalAmount > 0 ? Number(((item.amount / totalAmount) * 100).toFixed(1)) : 0,
    }));
  }, [data]);

  const categoryInsights = useMemo(() => categoryBreakdown.slice(0, 3), [categoryBreakdown]);
  const categoryTotal = useMemo(() => categoryBreakdown.reduce((sum, item) => sum + item.amount, 0), [categoryBreakdown]);
  const otherCategoryShare = useMemo(
    () => categoryBreakdown.slice(3).reduce((sum, item) => sum + item.share, 0),
    [categoryBreakdown],
  );

  const kpiCards = useMemo(() => {
    if (!data) {
      return [];
    }

    const profit = getProfitPresentation(data.stats);

    return [
      {
        title: '今日销售额',
        value: <AnimatedNumber value={data.stats.todaySales} />,
        icon: ShoppingBag,
        tone: 'blue' as const,
        trend: buildTrendBadge(data.stats.salesGrowth, '较昨日'),
        caption: '销售订单与回款节奏',
        onClick: () => navigate('/sales'),
      },
      {
        title: profit.title,
        value: <AnimatedNumber value={profit.value} />,
        icon: TrendingUp,
        tone: 'violet' as const,
        trend:
          profitMargin != null
            ? { text: `毛利率 ${profitMargin.toFixed(1)}%`, tone: 'neutral' as const }
            : undefined,
        caption: profit.caption,
        onClick: () => navigate('/sales/report'),
      },
      {
        title: '库存总值',
        value: <AnimatedNumber value={data.stats.inventoryValue} />,
        icon: Package,
        tone: 'blue' as const,
        caption: enableStockWarning ? `${formatCount(visibleWarningCount)} 项预警待处理` : '库存预警提示已关闭',
        onClick: () => navigate('/stock'),
      },
      {
        title: '应收账款',
        value: <AnimatedNumber value={data.stats.receivable} />,
        icon: CreditCard,
        tone: 'amber' as const,
        caption: `应付 ${formatCurrency(data.stats.payable)}`,
        onClick: () => navigate('/finance'),
      },
    ];
  }, [data, enableStockWarning, navigate, profitMargin, visibleWarningCount]);

  const metricCards = useMemo(() => {
    if (!data) {
      return [];
    }

    return [
      {
        title: '本月销售',
        value: formatCurrency(data.stats.monthSales),
        hint: data.stats.salesGrowth >= 0 ? '本月营收表现稳定' : '销售节奏需要修复',
        icon: Wallet,
        tone: 'blue' as const,
        onClick: () => navigate('/sales'),
      },
      {
        title: '本月采购',
        value: formatCurrency(data.stats.monthPurchase),
        hint: data.stats.purchaseGrowth >= 0 ? '采购投入保持有序' : '采购节奏低于上月',
        icon: ShoppingCart,
        tone: 'blue' as const,
        onClick: () => navigate('/purchase'),
      },
      {
        title: '应付账款',
        value: formatCurrency(data.stats.payable),
        hint: `供应商 ${formatCount(data.stats.supplierCount)} 家`,
        icon: CreditCard,
        tone: 'amber' as const,
        onClick: () => navigate('/finance'),
      },
      {
        title: '今日订单',
        value: formatCount(data.stats.todayOrderCount),
        hint: data.stats.orderGrowth >= 0 ? '成交执行节奏健康' : '订单节奏较昨日回落',
        icon: Clock3,
        tone: 'blue' as const,
        onClick: () => navigate('/sales'),
      },
      {
        title: '商品总数',
        value: formatCount(data.stats.productCount),
        hint: enableStockWarning ? `预警 ${formatCount(visibleWarningCount)} 项` : '库存预警提示已关闭',
        icon: Package,
        tone: 'purple' as const,
        onClick: () => navigate('/products'),
      },
      {
        title: '客户总数',
        value: formatCount(data.stats.customerCount),
        hint: `活跃供应商 ${formatCount(data.stats.supplierCount)} 家`,
        icon: Users,
        tone: 'indigo' as const,
        onClick: () => navigate('/customers'),
      },
    ];
  }, [data, enableStockWarning, navigate, visibleWarningCount]);

  const recentOrderColumns: TableProps<RecentOrderItem>['columns'] = [
    {
      title: '订单号',
      dataIndex: 'orderNo',
      key: 'orderNo',
      width: 220,
      render: (orderNo: RecentOrderItem['orderNo']) => (
        <TableCellStack
          primary={
            <Text copyable={{ text: orderNo, tooltips: ['复制订单号', '已复制'] }} className="dashboard-table__code">
              {orderNo}
            </Text>
          }
          secondary="订单编号"
        />
      ),
    },
    {
      title: '客户',
      dataIndex: 'customer',
      key: 'customer',
      width: 220,
      render: (customer: RecentOrderCustomer | undefined) => {
        const primaryName = customer?.shortName || customer?.name || '未填写客户';
        const secondaryName = customer?.shortName && customer?.name && customer.shortName !== customer.name ? customer.name : '客户主体';
        return <TableCellStack primary={primaryName} secondary={secondaryName} />;
      },
    },
    {
      title: '金额',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 148,
      align: 'right',
      render: (totalAmount: RecentOrderItem['totalAmount']) => (
        <TableCellStack
          align="right"
          primary={formatCurrency(totalAmount)}
          primaryClassName="dashboard-table__primary--accent"
          secondary="含税成交"
        />
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 148,
      align: 'center',
      render: (status: RecentOrderItem['status']) => {
        const statusConfig = getStatusConfig(status);
        return (
          <Tag className={`dashboard-status-tag dashboard-status-tag--${statusConfig.tone}`} style={statusConfig.style}>
            {statusConfig.text}
          </Tag>
        );
      },
    },
    {
      title: '时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 112,
      align: 'right',
      render: (createdAt: RecentOrderItem['createdAt']) => {
        const createdTime = dayjs(createdAt);
        return <TableCellStack align="right" primary={createdTime.format('MM-DD')} secondary={createdTime.format('HH:mm')} />;
      },
    },
  ];

  const stockWarningColumns: TableProps<StockWarningItem>['columns'] = [
    {
      title: '商品名称',
      dataIndex: 'name',
      key: 'name',
      render: (name: StockWarningItem['name']) => <TableCellStack primary={name} secondary="商品名称" />,
    },
    {
      title: '编码',
      dataIndex: 'code',
      key: 'code',
      width: 188,
      responsive: ['md'],
      render: (code: StockWarningItem['code']) => (
        <TableCellStack
          primary={
            <Text copyable={{ text: code, tooltips: ['复制编码', '已复制'] }} className="dashboard-table__code dashboard-table__code--muted">
              {code}
            </Text>
          }
          secondary="商品编码"
        />
      ),
    },
    {
      title: '当前库存',
      dataIndex: 'stockQty',
      key: 'stockQty',
      width: 138,
      align: 'right',
      render: (stockQty: StockWarningItem['stockQty'], record: StockWarningItem) => (
        <TableCellStack
          align="right"
          primary={`${stockQty} ${record.unit}`}
          primaryClassName="dashboard-table__primary--warn"
          secondary="当前可用"
        />
      ),
    },
    {
      title: '最低库存',
      dataIndex: 'minStock',
      key: 'minStock',
      width: 138,
      align: 'right',
      render: (minStock: StockWarningItem['minStock']) => (
        <TableCellStack align="right" primary={formatCount(minStock)} secondary="预警阈值" />
      ),
    },
  ];

  if (loading && !data) {
    return (
      <div className="dashboard-container" aria-busy="true" aria-label="正在载入经营数据">
        <div className="dashboard-shell dashboard-skeleton">
          <header className="dashboard-overview"><div><h1 className="dashboard-overview__title">仪表盘</h1><p role="status">正在载入经营数据…</p></div></header>
          <Row gutter={[16, 16]}>
            {[0, 1, 2, 3].map((item) => <Col key={item} xs={24} md={12} xl={6}><div className="dashboard-skeleton__card"><Skeleton active paragraph={{ rows: 2 }} /></div></Col>)}
          </Row>
          <Row gutter={[16, 16]}>
            {[16, 8].map((span) => <Col key={span} xs={24} xl={span}><div className="dashboard-skeleton__chart"><Skeleton active paragraph={{ rows: 7 }} /></div></Col>)}
          </Row>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="dashboard-container dashboard-loading-state dashboard-loading-state--empty">
        <DashboardEmptyState
          icon={RefreshCw}
          title="经营数据暂时不可用"
          description="本次仪表盘数据未成功加载，请重新刷新后继续查看最新经营情况。"
          tone="slate"
          action={
            <Button className="dashboard-overview__button" icon={<RefreshCw size={16} />} onClick={requestRefresh} loading={loading}>
              重新加载
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="dashboard-container">
      <div className="dashboard-shell">
        <section className="dashboard-overview">
          <div className="dashboard-overview__main">
            <h1 className="dashboard-overview__title">仪表盘</h1>
            <p className="dashboard-overview__subtitle">{overviewNarrative}</p>
          </div>

          <div className="dashboard-overview__side">
            <div className="dashboard-overview__meta">
              <span className="dashboard-overview__meta-item">{dashboardDateFormatter.format(currentTime.toDate())}</span>
              <span className="dashboard-overview__meta-item">图表范围 近 {loadedTimeRange} 天</span>
              <span className="dashboard-overview__meta-item" role="status">
                {loading ? '正在更新…' : loadFailed ? '更新失败，保留上次数据' : `最近同步 ${lastSyncedAt?.format('HH:mm:ss') || '—'}`}
              </span>
              {enableStockWarning ? (
                <span className="dashboard-overview__meta-item dashboard-overview__meta-item--warn">
                  库存预警 {visibleWarningCount} 项
                </span>
              ) : null}
            </div>
            <div className="dashboard-overview__actions">
              <div className="dashboard-overview__range">
                <Segmented
                  aria-label="图表统计范围"
                  options={TIME_RANGE_OPTIONS}
                  value={timeRange}
                  onChange={(value) => setTimeRange(Number(value))}
                />
              </div>
              <Button
                className="dashboard-overview__button"
                icon={<RefreshCw size={16} />}
                onClick={requestRefresh}
                loading={loading}
              >
                刷新
              </Button>
            </div>
          </div>
        </section>

        {loadFailed ? <Alert type="warning" showIcon message="刷新未完成，当前展示上次成功加载的数据。" action={<Button size="small" onClick={requestRefresh} loading={loading}>重试</Button>} /> : null}

        <section className="dashboard-kpi-grid" aria-label="核心经营指标">
          {kpiCards.map((item) => (
            <KPICard key={item.title} {...item} />
          ))}
        </section>

        <section className="dashboard-metric-grid" aria-label="业务概况">
          {metricCards.map((item) => (
            <MetricCard key={item.title} {...item} />
          ))}
        </section>

        <Row gutter={[16, 16]}>
          <Col xs={24} xl={16}>
            <DashboardPanel
              title="经营趋势"
              subtitle={`近 ${loadedTimeRange} 天销售、采购与毛利变化`}
              extra={<span className="dashboard-panel__extra-text">最近同步 {lastSyncedAt?.format('HH:mm:ss') || '—'}</span>}
              className="dashboard-panel--main-chart"
            >
              <div className="dashboard-trend-summary">
                {trendSummary.map((item) => (
                  <div key={item.label} className="dashboard-trend-summary__item">
                    <span className="dashboard-trend-summary__label">{item.label}</span>
                    <strong className="dashboard-trend-summary__value">{item.value}</strong>
                    <span className="dashboard-trend-summary__hint">{item.hint}</span>
                  </div>
                ))}
              </div>
              <div className="dashboard-chart-frame dashboard-chart-frame--trend">
                <TrendChart data={data.salesTrend} timeRange={loadedTimeRange} />
              </div>
            </DashboardPanel>
          </Col>

          <Col xs={24} xl={8}>
            <DashboardPanel
              title="分类销售结构"
              subtitle={`近 ${loadedTimeRange} 天各品类的销售贡献`}
              extra={<span className="dashboard-panel__extra-text">{categoryBreakdown.length} 个分类</span>}
              className="dashboard-panel--category-card"
            >
              <div className="dashboard-category-visual">
                <div className="dashboard-category-visual__chart">
                  <div className="dashboard-chart-frame dashboard-chart-frame--category">
                    <CategoryPieChart data={data.categorySales} />
                  </div>
                  {categoryBreakdown.length > 0 ? (
                    <div className="dashboard-category-visual__center">
                      <span>总销售额</span>
                      <strong>{formatCurrency(categoryTotal)}</strong>
                    </div>
                  ) : null}
                </div>
                <p className="dashboard-category-visual__note">
                  {categoryBreakdown.length > 3 ? `其余 ${categoryBreakdown.length - 3} 类合计 ${otherCategoryShare.toFixed(1)}%` : `当前展示 ${categoryBreakdown.length} 个分类`}
                </p>
              </div>

              {categoryInsights.length > 0 ? (
                <div className="dashboard-category-list">
                  {categoryInsights.map((item) => (
                    <div key={item.name} className="dashboard-category-list__item">
                      <div className="dashboard-category-list__main">
                        <span className="dashboard-category-list__dot" style={{ backgroundColor: item.color }} />
                        <div className="dashboard-category-list__text">
                          <p className="dashboard-category-list__title">{item.name}</p>
                          <p className="dashboard-category-list__meta">销售额 {formatCurrency(item.amount)}</p>
                        </div>
                      </div>
                      <span className="dashboard-category-list__value">{item.share}%</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </DashboardPanel>
          </Col>
        </Row>

        <Row gutter={[16, 16]}>
          <Col xs={24} xl={12}>
            <DashboardPanel
              title="热销商品"
              subtitle={`近 ${loadedTimeRange} 天按销售额排名`}
              extra={<span className="dashboard-panel__extra-text">商品贡献</span>}
              className="dashboard-panel--analytics"
            >
              <div className="dashboard-chart-frame dashboard-chart-frame--bar">
                <BarChart
                  data={data.topProducts.map((item) => ({
                    name: item.name,
                    value: Number(item.total_amount),
                  }))}
                  color="#003A8C"
                  height={360}
                  valueFormatter={(value) => formatCurrency(value)}
                />
              </div>
            </DashboardPanel>
          </Col>

          <Col xs={24} xl={12}>
            <DashboardPanel
              title="优质客户"
              subtitle={`近 ${loadedTimeRange} 天按客户成交金额排名`}
              extra={<span className="dashboard-panel__extra-text">客户结构</span>}
              className="dashboard-panel--analytics"
            >
              <div className="dashboard-chart-frame dashboard-chart-frame--bar">
                <BarChart
                  data={data.topCustomers.map((item) => ({
                    name: item.short_name || item.name,
                    value: Number(item.total_amount),
                  }))}
                  color="#0F8B8D"
                  height={360}
                  valueFormatter={(value) => formatCurrency(value)}
                />
              </div>
            </DashboardPanel>
          </Col>
        </Row>

        <Row gutter={[16, 16]}>
          <Col xs={24} xl={enableStockWarning ? 12 : 24}>
            <DashboardPanel
              title="最新成交"
              subtitle="最近成交订单与执行状态"
              extra={<span className="dashboard-panel__extra-text">最新 {data.recentOrders.length} 条</span>}
              className="dashboard-table-panel"
              contentClassName="dashboard-panel__content--flush"
            >
              <div className="dashboard-table-shell">
                <Table
                  className="dashboard-table"
                  dataSource={data.recentOrders}
                  rowKey="id"
                  columns={recentOrderColumns}
                  pagination={false}
                  size="small"
                  scroll={{ x: 848 }}
                  locale={{
                    emptyText: (
                      <DashboardEmptyState
                        compact
                        icon={ShoppingBag}
                        title="暂无最新成交"
                        description="当前还没有可展示的成交记录，新的订单成交后会在这里出现。"
                        tone="blue"
                      />
                    ),
                  }}
                />
              </div>
            </DashboardPanel>
          </Col>

          {enableStockWarning ? (
            <Col xs={24} xl={12}>
              <DashboardPanel
                title="库存预警"
                subtitle="低于库存阈值的商品，建议及时安排补货"
                extra={<span className="dashboard-panel__extra-text dashboard-panel__extra-text--warn">待处理 {visibleStockWarnings.length} 项</span>}
                className="dashboard-table-panel"
                contentClassName="dashboard-panel__content--flush"
              >
                <div className="dashboard-table-shell dashboard-table-shell--warn">
                  <Table
                    className="dashboard-table"
                    dataSource={visibleStockWarnings}
                    rowKey="id"
                    columns={stockWarningColumns}
                    pagination={false}
                    size="small"
                    scroll={{ x: 620 }}
                    rowClassName={(record) => (record.stockQty === 0 ? 'dashboard-table__row dashboard-table__row--critical' : 'dashboard-table__row')}
                    locale={{
                      emptyText: (
                        <DashboardEmptyState
                          compact
                          icon={Package}
                          title="暂无库存预警"
                          description="当前库存水位平稳，暂时没有需要优先处理的低库存商品。"
                          tone="amber"
                        />
                      ),
                    }}
                  />
                </div>
              </DashboardPanel>
            </Col>
          ) : null}
        </Row>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return <RefinedWorkspace><Dashboard /></RefinedWorkspace>;
}
