import React from 'react';
import type { PropsWithChildren, ReactNode } from 'react';
import { useState } from 'react';
import { Empty, Segmented, Table } from 'antd';
import type { TableProps } from 'antd';
import { AnimatedNumber } from './AnimatedNumber';
import { PageReveal } from './PageReveal';

export function ManagementWorkspace({ title, description, children }: PropsWithChildren<{
  title: string;
  description: string;
}>) {
  return (
    <PageReveal className="management-workspace">
      <header className="management-page-heading"><h1>{title}</h1><p>{description}</p></header>
      {children}
    </PageReveal>
  );
}

interface ManagementMetricCardProps {
  title: string;
  value: number | string;
  icon: ReactNode;
  tone: 'primary' | 'success' | 'teal' | 'warning' | 'danger' | 'accent';
  prefix?: string;
  suffix?: ReactNode;
  precision?: number;
  note?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
}

/** 仅汇总数字使用动画；可筛选的指标使用原生按钮，支持键盘操作。 */
export function ManagementMetricCard({ title, value, icon, tone, prefix = '', suffix, precision, note, onClick, selected }: ManagementMetricCardProps) {
  // 未指定精度时保留原始数量的小数位，避免将库存数量取整。
  const decimalPart = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 }).format(Number(value)).split('.')[1];
  const displayPrecision = precision !== undefined ? precision : decimalPart?.length || 0;
  const content = <>
    <span className="management-metric-heading"><span>{title}</span><span className="management-metric-icon" aria-hidden="true">{icon}</span></span>
    <span className="management-metric-value"><AnimatedNumber value={value} prefix={prefix} precision={displayPrecision} />{suffix && <small>{suffix}</small>}</span>
    {note && <span className="management-metric-note">{note}</span>}
  </>;
  const className = `management-metric management-metric-${tone}`;
  return onClick
    ? <button type="button" className={`${className} management-metric-action`} onClick={onClick} aria-label={`筛选${title}`} aria-pressed={selected}>{content}</button>
    : <section className={className} aria-label={title}>{content}</section>;
}

type ManagementTableProps<RecordType extends object> = Omit<TableProps<RecordType>, 'title'> & {
  heading: string;
  count: number;
  toolbar?: ReactNode;
};

/** 表格密度只影响显示，分页、排序、筛选与业务回调原样传给 Ant Design。 */
export function ManagementTable<RecordType extends object>({ heading, count, toolbar, size = 'middle', className = '', locale, ...tableProps }: ManagementTableProps<RecordType>) {
  const [compact, setCompact] = useState(size === 'small');
  return (
    <section className="management-table-panel" aria-label={heading}>
      <div className="management-table-heading">
        <div><h2>{heading}</h2><span aria-live="polite">{count} 条记录</span>{toolbar}</div>
        <Segmented aria-label="表格密度" size="small" options={['舒适', '紧凑']} value={compact ? '紧凑' : '舒适'} onChange={value => setCompact(value === '紧凑')} />
      </div>
      <Table<RecordType>
        {...tableProps}
        className={`management-table ${compact ? 'management-table-compact' : ''} ${className}`}
        size={compact ? 'small' : 'middle'}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无匹配的数据" />, ...locale }}
      />
    </section>
  );
}
