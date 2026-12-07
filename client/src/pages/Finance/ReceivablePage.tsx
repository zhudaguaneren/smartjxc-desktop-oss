import { ManagementWorkspace, ManagementMetricCard as MetricCard, ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Space, Tag, Input, Row, Col, Select, Typography, Tooltip, Progress, Alert } from 'antd';
import {
  UserOutlined, DollarOutlined, SearchOutlined,
  ReloadOutlined, EyeOutlined,
  CheckCircleOutlined, ExclamationCircleOutlined,
  AccountBookOutlined,
  WalletOutlined, BankOutlined
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  financeService,
  type ReceivableStats as CustomerStat,
} from '../../services/finances';
import { renderFinanceDueCell } from './financeDueCell';
import {
  getAgingBucketFilterLabel,
  matchesReceivableAgingBucket,
  parseAgingBucketFilter,
} from './receivableAging';
import { useUserStore } from '../../stores/userStore';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

import { useReceivableCollection } from './useReceivableCollection';
import { useLatestRequest } from '../../hooks/useLatestRequest';

const { Text } = Typography;
const ReceivableReceiveModal = lazyWithRetry(
  () => import('./components/ReceivableReceiveModal'),
  './components/ReceivableReceiveModal',
);
const ReceivableDetailDrawer = lazyWithRetry(
  () => import('./components/ReceivableDetailDrawer'),
  './components/ReceivableDetailDrawer',
);
interface ReceivableDisplayStats {
  customerCount: number;
  totalReceivable: number;
  hasReceivableCount: number;
  totalSales: number;
  totalReceived: number;
}

const Receivable: React.FC = () => {
  const { hasPermission } = useUserStore();
  const canReceive = hasPermission('sales:receive');
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<CustomerStat[]>([]);
  const [stats, setStats] = useState<ReceivableDisplayStats>({
    customerCount: 0,
    totalReceivable: 0,
    hasReceivableCount: 0,
    totalSales: 0,
    totalReceived: 0
  });
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [query, setQuery] = useState({ keyword: '', status: '' });
  const [loadError, setLoadError] = useState(false);
  const queryRequest = useLatestRequest();

  const [detailCustomer, setDetailCustomer] = useState<CustomerStat | null>(null);
  const routeCustomerId = Number(searchParams.get('customerId') || 0);
  const routeAction = searchParams.get('action');
  const routeAgingBucket = parseAgingBucketFilter(searchParams.get('agingBucket'));
  const activeAgingBucketLabel = routeAgingBucket ? getAgingBucketFilterLabel(routeAgingBucket) : '';

  const fetchData = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    await queryRequest.run(
      () => financeService.getReceivableStats(query),
      (res) => {
        if (!res.success || !res.data) throw new Error(res.message || '获取应收数据失败');
        const list = res.data.list;
        setData(list);
        setStats({
          ...res.data.stats,
          totalSales: list.reduce((sum: number, item: CustomerStat) => sum + item.salesTotal, 0),
          totalReceived: list.reduce((sum: number, item: CustomerStat) => sum + item.receivedTotal, 0)
        });
        setLoading(false);
      },
      () => {
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [query, queryRequest]);

  useEffect(() => {
    void fetchData();
    return () => queryRequest.invalidate();
  }, [fetchData, queryRequest]);

  const handleSearch = () => {
    const next = { keyword: keyword.trim(), status: statusFilter };
    if (next.keyword === query.keyword && next.status === query.status) void fetchData();
    else setQuery(next);
  };
  const handleReset = () => {
    setKeyword('');
    setStatusFilter('');
    if (!query.keyword && !query.status) void fetchData();
    else setQuery({ keyword: '', status: '' });
  };

  const session = useReceivableCollection(canReceive, () => { void fetchData(); });
  const { open: handleReceive, quick: handleQuickReceiveAll } = session;
  const handleViewDetail = useCallback((customer: CustomerStat) => setDetailCustomer(customer), []);
  const receiveActionRef = useRef(handleReceive);
  receiveActionRef.current = handleReceive;

  useEffect(() => {
    if (!routeCustomerId || !routeAction || data.length === 0) {
      return;
    }

    const targetCustomer = data.find((item) => item.id === routeCustomerId);
    if (!targetCustomer) {
      return;
    }

    const consumeRouteAction = async () => {
      if (routeAction === 'receive' && canReceive) {
        receiveActionRef.current(targetCustomer);
      } else {
        await handleViewDetail(targetCustomer);
      }

      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('customerId');
      nextParams.delete('action');
      setSearchParams(nextParams, { replace: true });
    };

    consumeRouteAction();
  }, [canReceive, data, routeCustomerId, routeAction, searchParams, setSearchParams, handleViewDetail]);

  const filteredData = useMemo(() => {
    if (!routeAgingBucket) {
      return data;
    }

    return data.filter((item) => matchesReceivableAgingBucket(item, routeAgingBucket));
  }, [data, routeAgingBucket]);

  const displayStats = useMemo(() => {
    if (!routeAgingBucket) {
      return stats;
    }

    return {
      customerCount: filteredData.length,
      totalReceivable: filteredData.reduce((sum, item) => sum + Math.max(item.balance, 0), 0),
      hasReceivableCount: filteredData.filter((item) => item.balance > 0).length,
      totalSales: filteredData.reduce((sum, item) => sum + item.salesTotal, 0),
      totalReceived: filteredData.reduce((sum, item) => sum + item.receivedTotal, 0),
    };
  }, [filteredData, routeAgingBucket, stats]);

  const handleClearAgingBucket = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('agingBucket');
    setSearchParams(nextParams, { replace: true });
  };

  const columns = useMemo<ColumnsType<CustomerStat>>(() => [
    {
      title: '客户信息',
      key: 'customer',
      width: 200,
      render: (_value: unknown, record: CustomerStat) => (
        <div>
          <Space>
            <UserOutlined className="finance-party-icon" />
            <Tooltip title={record.name}>
              <Text strong>{record.shortName || record.name}</Text>
            </Tooltip>
          </Space>
          <div className="finance-party-meta">
            {record.code && <span>编码: {record.code}</span>}
            {record.phone && <span style={{ marginLeft: 8 }}>电话: {record.phone}</span>}
          </div>
        </div>
      )
    },
    {
      title: '销售总额',
      dataIndex: 'salesTotal',
      key: 'salesTotal',
      width: 120,
      align: 'right' as const,
      sorter: (a: CustomerStat, b: CustomerStat) => a.salesTotal - b.salesTotal,
      render: (val: number) => <Text>¥{val.toFixed(2)}</Text>
    },
    {
      title: '已收金额',
      dataIndex: 'receivedTotal',
      key: 'receivedTotal',
      width: 120,
      align: 'right' as const,
      render: (val: number) => <Text type="success">¥{val.toFixed(2)}</Text>
    },
    {
      title: '应收余额',
      dataIndex: 'balance',
      key: 'balance',
      width: 130,
      align: 'right' as const,
      sorter: (a: CustomerStat, b: CustomerStat) => a.balance - b.balance,
      defaultSortOrder: 'descend' as const,
      render: (val: number, record: CustomerStat) => {
        const percent = record.salesTotal > 0
          ? (record.receivedTotal / record.salesTotal * 100)
          : 100;

        return (
          <div>
            {val > 0 ? (
              <Text type="danger" strong>¥{val.toFixed(2)}</Text>
            ) : val < 0 ? (
              <Tooltip title="预收款">
                <Text type="warning">-¥{Math.abs(val).toFixed(2)}</Text>
              </Tooltip>
            ) : (
              <Text type="success">¥0.00</Text>
            )}
            <Progress
              percent={percent}
              size="small"
              showInfo={false}
              strokeColor={percent >= 100 ? '#52c41a' : (percent >= 50 ? '#faad14' : '#ff4d4f')}
              style={{ marginTop: 4 }}
            />
          </div>
        );
      }
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (status: string) => {
        let badgeClass = 'pill-badge-default';
        let text = '已结清';
        if (status === 'receivable') {
          badgeClass = 'pill-badge-error';
          text = '有应收';
        }
        if (status === 'prepaid') {
          badgeClass = 'pill-badge-warning';
          text = '有预收';
        }
        if (status === 'clear') {
          badgeClass = 'pill-badge-success';
        }

        return <Tag className={`pill-badge ${badgeClass}`}>{text}</Tag>;
      }
    },
    {
      title: '应收期限',
      key: 'dueDate',
      width: 150,
      render: (_value: unknown, record: CustomerStat) =>
        renderFinanceDueCell(record, handleViewDetail)
    },
    {
      title: '操作',
      key: 'action',
      width: 200,
      render: (_value: unknown, record: CustomerStat) => (
        <Space>
          <Tooltip title="查看详情">
            <Button
              type="link"
              size="small"
              icon={<EyeOutlined />}
              onClick={() => handleViewDetail(record)}
            >
              详情
            </Button>
          </Tooltip>
          <Tooltip title={record.balance <= 0 ? '没有应收款' : ''}>
            <Button
              type="primary"
              size="small"
              icon={<DollarOutlined />}
              onClick={() => handleReceive(record)}
              disabled={record.balance <= 0 || !canReceive}
            >
              收款
            </Button>
          </Tooltip>
          {record.balance > 0 && canReceive && (
            <Tooltip title="全额收款">
              <Button
                type="link"
                size="small"
                icon={<CheckCircleOutlined />}
                onClick={() => handleQuickReceiveAll(record)}
              >
                全收
              </Button>
            </Tooltip>
          )}
        </Space>
      )
    }
  ], [canReceive, handleQuickReceiveAll, handleReceive, handleViewDetail]);

  const receivedPercent = displayStats.totalSales > 0
    ? (displayStats.totalReceived / displayStats.totalSales * 100).toFixed(1)
    : '100';

  return (
    <ManagementWorkspace title="应收账款" description="查看客户应收余额，跟进收款与账龄。">
      <Row gutter={0} className="management-metrics finance-summary">
        <Col xs={12} lg={6}>
          <MetricCard
            title="销售总额"
            value={displayStats.totalSales}
            prefix="¥"
            precision={2}
            icon={<AccountBookOutlined />}
            tone="primary"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="已收款金额"
            value={displayStats.totalReceived}
            prefix="¥"
            precision={2}
            suffix={<span className="finance-summary-percentage"> ({receivedPercent}%)</span>}
            icon={<BankOutlined />}
            tone="success"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="应收账款余额"
            value={displayStats.totalReceivable}
            prefix="¥"
            precision={2}
            icon={<WalletOutlined />}
            tone="warning"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="有应收客户"
            value={displayStats.hasReceivableCount}
            suffix={` / ${displayStats.customerCount}`}
            icon={<ExclamationCircleOutlined />}
            tone="warning"
          />
        </Col>
      </Row>

      {routeAgingBucket && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={`当前账龄筛选：${activeAgingBucketLabel}`}
          description={`已按账龄分组筛出 ${filteredData.length} 个客户，可继续查看详情或直接收款。`}
          action={
            <Button size="small" type="link" onClick={handleClearAgingBucket}>
              清除筛选
            </Button>
          }
        />
      )}

      {loadError && <Alert type="error" showIcon message="获取应收数据失败，当前结果可能不是最新数据" style={{ marginBottom: 16 }}
        action={<Button onClick={() => void fetchData()}>重试</Button>} />}
      <div className="finance-register">
        <section className="management-filter-panel finance-filters" aria-label="应收账款筛选">
          <div className="management-filter-row">
            <Input className="management-keyword" aria-label="搜索客户" placeholder="搜索客户名称/编码/电话" allowClear value={keyword} onChange={(e) => setKeyword(e.target.value)} onPressEnter={handleSearch} prefix={<SearchOutlined />} />
            <Select className="management-status-filter" aria-label="应收状态" placeholder="应收状态" allowClear value={statusFilter || undefined} onChange={(value) => setStatusFilter(value || '')} options={[{ value: 'receivable', label: '有应收' }, { value: 'prepaid', label: '有预收' }, { value: 'clear', label: '已结清' }]} />
            <Space size={10}>
              <Button icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
            </Space>
          </div>
        </section>
        <ManagementTable heading="客户账款" count={filteredData.length} scroll={{ x: 1400 }}
          columns={columns}
          dataSource={filteredData}
          rowKey="id"
          loading={loading}
          size="middle"
          pagination={{
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (total) => `共 ${total} 个客户`
          }}
        />
      </div>


      <Suspense fallback={null}>
        <ReceivableReceiveModal session={session} />
      </Suspense>

      <Suspense fallback={null}>
        <ReceivableDetailDrawer customer={detailCustomer} canReceive={canReceive}
          onClose={() => setDetailCustomer(null)} onReceive={handleReceive} />
      </Suspense>
    </ManagementWorkspace>
  );
};

export default Receivable;
