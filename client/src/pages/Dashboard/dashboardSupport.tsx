import React from 'react';
import { Card } from 'antd';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { DashboardStats } from '../../services/dashboard';

interface SalesTrendItem {
  date: string;
  sales: number;
  purchase: number;
  profit: number;
}

interface CategorySalesItem {
  name: string;
  total_amount?: string | number;
  value?: number;
}

interface RankingItem {
  name: string;
  short_name?: string;
  total_amount: string | number;
}

export interface StockWarningItem {
  id: number;
  name: string;
  code: string;
  stockQty: number;
  minStock: number;
  unit: string;
}

export interface RecentOrderCustomer {
  shortName?: string;
  name?: string;
}

export interface RecentOrderItem {
  id: number;
  orderNo: string;
  customer?: RecentOrderCustomer;
  totalAmount: number | string;
  status: string;
  createdAt: string;
}

export interface DashboardData {
  stats: DashboardStats;
  salesTrend: SalesTrendItem[];
  categorySales: CategorySalesItem[];
  topProducts: RankingItem[];
  stockWarnings: StockWarningItem[];
  topCustomers: RankingItem[];
  recentOrders: RecentOrderItem[];
}

interface DashboardPanelProps {
  title: string;
  subtitle: string;
  extra?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
}

type TrendTone = 'positive' | 'negative' | 'neutral';
type DashboardIcon = React.ComponentType<{
  size?: string | number;
  className?: string;
  color?: string;
}>;
type KpiTone = 'blue' | 'violet' | 'emerald' | 'amber';
type MetricTone = 'blue' | 'green' | 'red' | 'amber' | 'cyan' | 'purple' | 'indigo';

interface TrendBadgeConfig {
  text: string;
  tone: TrendTone;
  icon?: DashboardIcon;
}

interface KPIItemProps {
  title: string;
  value: React.ReactNode;
  icon: DashboardIcon;
  tone: KpiTone;
  trend?: TrendBadgeConfig;
  caption?: string;
  onClick?: () => void;
}

interface MetricCardProps {
  title: string;
  value: string;
  hint: string;
  icon: DashboardIcon;
  tone: MetricTone;
  onClick?: () => void;
}

type StatusTone = 'neutral' | 'attention' | 'active' | 'success' | 'danger' | 'violet';
type EmptyTone = 'blue' | 'teal' | 'amber' | 'slate';

interface StatusConfig {
  text: string;
  tone: StatusTone;
  style: React.CSSProperties;
}

interface DashboardEmptyStateProps {
  icon: DashboardIcon;
  title: string;
  description: string;
  tone?: EmptyTone;
  compact?: boolean;
  action?: React.ReactNode;
}

interface TableCellStackProps {
  primary: React.ReactNode;
  secondary?: React.ReactNode;
  align?: 'left' | 'right';
  primaryClassName?: string;
  secondaryClassName?: string;
}

export const TIME_RANGE_OPTIONS = [
  { label: '近7天', value: 7 },
  { label: '近30天', value: 30 },
  { label: '近90天', value: 90 },
];

export const CATEGORY_COLORS = ['#003A8C', '#0F8B8D', '#C6924A', '#5B8DEF', '#6B7280', '#7AA6A1', '#B8C4D6', '#7B88A1'];

const currencyFormatter = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatCurrency = (value: number | string | undefined) => `¥${currencyFormatter.format(Number(value || 0))}`;
export const formatCount = (value: number | string | undefined) => Number(value || 0).toLocaleString();

export const buildTrendBadge = (value: number | undefined | null, label: string): TrendBadgeConfig | undefined => {
  if (value == null) {
    return undefined;
  }

  if (value > 0) {
    return {
      text: `${value.toFixed(1)}% ${label}`,
      tone: 'positive',
      icon: ArrowUpRight,
    };
  }

  if (value < 0) {
    return {
      text: `${Math.abs(value).toFixed(1)}% ${label}`,
      tone: 'negative',
      icon: ArrowDownRight,
    };
  }

  return {
    text: `0.0% ${label}`,
    tone: 'neutral',
  };
};

export const getProfitMargin = (stats: DashboardStats) => {
  if (stats.profitMargin !== undefined) {
    return stats.profitMargin;
  }

  if (stats.todaySales > 0) {
    return Number(((stats.todayProfit / stats.todaySales) * 100).toFixed(1));
  }

  return undefined;
};

export const getProfitPresentation = (stats: DashboardStats) => {
  const hasNewContract =
    stats.knownProfit !== undefined ||
    stats.profitComplete !== undefined ||
    stats.costCoverageRate !== undefined;
  const value = stats.knownProfit ?? stats.todayProfit;

  if (!hasNewContract || stats.profitComplete !== false) {
    return {
      title: '今日毛利',
      value,
      caption: stats.costCoverageRate !== undefined
        ? `成本覆盖率 ${stats.costCoverageRate.toFixed(1)}%`
        : '利润结构与报价质量',
    };
  }

  return {
    title: '今日已知利润',
    value,
    caption: `成本覆盖率 ${(stats.costCoverageRate ?? 0).toFixed(1)}%，待核成本收入 ${formatCurrency(stats.unknownCostRevenue)}`,
  };
};

export const getStatusConfig = (status: string): StatusConfig => {
  const configs: Record<string, StatusConfig> = {
    draft: {
      text: '草稿',
      tone: 'neutral',
      style: { background: '#f6f8fb', color: '#66758b', borderColor: 'rgba(107, 114, 128, 0.16)' },
    },
    in_progress: {
      text: '进行中',
      tone: 'active',
      style: { background: 'rgba(15, 139, 141, 0.10)', color: '#0d6f71', borderColor: 'rgba(15, 139, 141, 0.18)' },
    },
    completed: {
      text: '已完成',
      tone: 'success',
      style: { background: 'rgba(15, 139, 141, 0.10)', color: '#0b6d70', borderColor: 'rgba(15, 139, 141, 0.18)' },
    },
    cancelled: {
      text: '已取消',
      tone: 'danger',
      style: { background: 'rgba(163, 107, 107, 0.10)', color: '#8a5b5b', borderColor: 'rgba(163, 107, 107, 0.18)' },
    },
    partially_returned: {
      text: '部分退货',
      tone: 'attention',
      style: { background: 'rgba(198, 146, 74, 0.10)', color: '#a9752f', borderColor: 'rgba(198, 146, 74, 0.18)' },
    },
    fully_returned: {
      text: '全部退货',
      tone: 'violet',
      style: { background: 'rgba(123, 136, 161, 0.11)', color: '#5e6a81', borderColor: 'rgba(123, 136, 161, 0.18)' },
    },
  };

  return (
    configs[status] || {
      text: status,
      tone: 'neutral',
      style: { background: '#f6f8fb', color: '#66758b', borderColor: 'rgba(107, 114, 128, 0.16)' },
    }
  );
};

export function DashboardPanel({ title, subtitle, extra, className, contentClassName, children }: DashboardPanelProps) {
  return (
    <Card bordered={false} className={`dashboard-panel ${className || ''}`.trim()} bodyStyle={{ padding: 0 }}>
      <div className="dashboard-panel__header">
        <div className="dashboard-panel__heading">
          <h2 className="dashboard-panel__title">{title}</h2>
          <p className="dashboard-panel__subtitle">{subtitle}</p>
        </div>
        {extra ? <div className="dashboard-panel__extra">{extra}</div> : null}
      </div>
      <div className={`dashboard-panel__content ${contentClassName || ''}`.trim()}>{children}</div>
    </Card>
  );
}

export function KPICard({ title, value, icon: Icon, tone, trend, caption, onClick }: KPIItemProps) {
  const TrendIcon = trend?.icon;

  return (
    <Card
      bordered={false}
      hoverable={!!onClick}
      className={`dashboard-kpi-card dashboard-kpi-card--${tone}`}
      bodyStyle={{ padding: 0, height: '100%' }}
    >
      <div className="dashboard-kpi-card__body">
        <div className="dashboard-kpi-card__top">
          <div>
            <p className="dashboard-kpi-card__label">{title}</p>
            <p className="dashboard-kpi-card__value">{value}</p>
          </div>
          <div className="dashboard-kpi-card__icon">
            <Icon size={18} color="currentColor" />
          </div>
        </div>

        <div className="dashboard-kpi-card__footer">
          <div className="dashboard-kpi-card__meta">
            {trend ? (
              <span className={`dashboard-trend-badge dashboard-trend-badge--${trend.tone}`}>
                {TrendIcon ? <TrendIcon size={14} /> : null}
                {trend.text}
              </span>
            ) : null}
            {caption ? <span className="dashboard-kpi-card__caption">{caption}</span> : null}
          </div>
          {onClick ? <button type="button" className="dashboard-card-link dashboard-kpi-card__link" onClick={onClick} aria-label={`查看${title}详情`}><ArrowUpRight size={16} aria-hidden="true" /></button> : null}
        </div>
      </div>
    </Card>
  );
}

export function MetricCard({ title, value, hint, icon: Icon, tone, onClick }: MetricCardProps) {
  return (
    <Card
      bordered={false}
      hoverable={!!onClick}
      className={`dashboard-metric-card dashboard-metric-card--${tone}`}
      bodyStyle={{ padding: 0, height: '100%' }}
    >
      <div className="dashboard-metric-card__body">
        <div className="dashboard-metric-card__text">
          <span className="dashboard-metric-card__label">{title}</span>
          <strong className="dashboard-metric-card__value">{value}</strong>
          <span className="dashboard-metric-card__hint">{hint}</span>
        </div>
        <div className="dashboard-metric-card__icon">
          <Icon size={16} />
        </div>
        {onClick ? <button type="button" className="dashboard-card-link dashboard-metric-card__link" onClick={onClick} aria-label={`查看${title}详情`}><ArrowUpRight size={14} aria-hidden="true" /></button> : null}
      </div>
    </Card>
  );
}

export function TableCellStack({
  primary,
  secondary,
  align = 'left',
  primaryClassName,
  secondaryClassName,
}: TableCellStackProps) {
  return (
    <div className={`dashboard-table__stack dashboard-table__stack--${align}`}>
      <div className={`dashboard-table__primary ${primaryClassName || ''}`.trim()}>{primary}</div>
      {secondary ? <div className={`dashboard-table__secondary ${secondaryClassName || ''}`.trim()}>{secondary}</div> : null}
    </div>
  );
}

export function DashboardEmptyState({
  icon: Icon,
  title,
  description,
  tone = 'blue',
  compact = false,
  action,
}: DashboardEmptyStateProps) {
  return (
    <div className={`dashboard-empty-state dashboard-empty-state--${tone} ${compact ? 'dashboard-empty-state--compact' : 'dashboard-empty-state--page'}`.trim()}>
      <div className="dashboard-empty-state__panel">
        <div className="dashboard-empty-state__icon">
          <Icon size={compact ? 18 : 22} />
        </div>
        <div className="dashboard-empty-state__content">
          <strong className="dashboard-empty-state__title">{title}</strong>
          <p className="dashboard-empty-state__description">{description}</p>
        </div>
        {action ? <div className="dashboard-empty-state__action">{action}</div> : null}
      </div>
    </div>
  );
}
