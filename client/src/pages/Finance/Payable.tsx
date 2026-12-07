import { ManagementWorkspace, ManagementMetricCard as MetricCard, ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Space, Tag, Input, message, Row, Col, Select, Typography, Tooltip, Progress, Alert } from 'antd';
import {
  ShopOutlined, DollarOutlined, SearchOutlined,
  ReloadOutlined, EyeOutlined,
  CheckCircleOutlined, ExclamationCircleOutlined,
  WalletOutlined, BankOutlined
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  financeService,
  type PayableStats as SupplierStat,
} from '../../services/finances';
import { renderFinanceDueCell } from './financeDueCell';
import {
  getPayableBucketFilterLabel,
  matchesPayableBucket,
  parsePayableBucketFilter,
} from './payableDueBuckets';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useUserStore } from '../../stores/userStore';

import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { usePayablePayment } from './usePayablePayment';

const { Text } = Typography;
const PayablePaymentModal = lazyWithRetry(() => import('./components/PayablePaymentModal'), './components/PayablePaymentModal');
const PayableDetailDrawer = lazyWithRetry(() => import('./components/PayableDetailDrawer'), './components/PayableDetailDrawer');

interface PayableDisplayStats {
  supplierCount: number;
  totalPayable: number;
  hasPayableCount: number;
  totalPurchase: number;
  totalPaid: number;
}

const Payable: React.FC = () => {
  const { hasPermission } = useUserStore();
  const canPay = hasPermission('purchases:pay');
  const [searchParams, setSearchParams] = useSearchParams();
  const latestRequest = useLatestRequest();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SupplierStat[]>([]);
  const [stats, setStats] = useState<PayableDisplayStats>({
    supplierCount: 0,
    totalPayable: 0,
    hasPayableCount: 0,
    totalPurchase: 0,
    totalPaid: 0
  });
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const [detailSupplier, setDetailSupplier] = useState<SupplierStat | null>(null);
  const routeSupplierId = Number(searchParams.get('supplierId') || 0);
  const routeAction = searchParams.get('action');
  const routePayableBucket = parsePayableBucketFilter(searchParams.get('payableBucket'));
  const activePayableBucketLabel = routePayableBucket ? getPayableBucketFilterLabel(routePayableBucket) : '';

  const fetchData = useCallback(async () => {
    const params: NonNullable<Parameters<typeof financeService.getPayableStats>[0]> = {
      keyword,
      status: statusFilter,
    };
    setLoading(true);
    const result = await latestRequest.run(
      () => financeService.getPayableStats(params),
      (res) => {
        if (res.success && res.data) {
          const list = res.data.list;
          setData(list);
          setStats({
            ...res.data.stats,
            totalPurchase: list.reduce((sum: number, item: SupplierStat) => sum + item.purchaseTotal, 0),
            totalPaid: list.reduce((sum: number, item: SupplierStat) => sum + item.paidTotal, 0)
          });
        }
      },
      (_error) => {
        message.error('获取数据失败');
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [keyword, latestRequest, statusFilter]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const session = usePayablePayment(canPay, () => { void fetchData(); });
  const { open: handlePay, quick: handleQuickPayAll } = session;
  const handleViewDetail = useCallback((supplier: SupplierStat) => setDetailSupplier(supplier), []);
  const payActionRef = useRef(handlePay);
  payActionRef.current = handlePay;

  useEffect(() => {
    if (!routeSupplierId || !routeAction || data.length === 0) {
      return;
    }

    const targetSupplier = data.find((item) => item.id === routeSupplierId);
    if (!targetSupplier) {
      return;
    }

    const consumeRouteAction = async () => {
      if (routeAction === 'pay' && canPay) {
        payActionRef.current(targetSupplier);
      } else {
        await handleViewDetail(targetSupplier);
      }

      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('supplierId');
      nextParams.delete('action');
      setSearchParams(nextParams, { replace: true });
    };

    consumeRouteAction();
  }, [canPay, data, routeSupplierId, routeAction, searchParams, setSearchParams, handleViewDetail]);

  const filteredData = useMemo(() => {
    if (!routePayableBucket) {
      return data;
    }

    return data.filter((item) => matchesPayableBucket(item, routePayableBucket));
  }, [data, routePayableBucket]);

  const displayStats = useMemo(() => {
    if (!routePayableBucket) {
      return stats;
    }

    return {
      supplierCount: filteredData.length,
      totalPayable: filteredData.reduce((sum, item) => sum + Math.max(item.balance, 0), 0),
      hasPayableCount: filteredData.filter((item) => item.balance > 0).length,
      totalPurchase: filteredData.reduce((sum, item) => sum + item.purchaseTotal, 0),
      totalPaid: filteredData.reduce((sum, item) => sum + item.paidTotal, 0),
    };
  }, [filteredData, routePayableBucket, stats]);

  const handleClearPayableBucket = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('payableBucket');
    setSearchParams(nextParams, { replace: true });
  };

  const columns = useMemo<ColumnsType<SupplierStat>>(() => [
    {
      title: '供应商信息',
      key: 'supplier',
      width: 200,
      render: (_value: unknown, record: SupplierStat) => (
        <div>
          <Space>
            <ShopOutlined className="finance-party-icon" />
            <Text strong>{record.name}</Text>
          </Space>
          <div className="finance-party-meta">
            {record.code && <span>编码: {record.code}</span>}
            {record.phone && <span style={{ marginLeft: 8 }}>电话: {record.phone}</span>}
          </div>
        </div>
      )
    },
    {
      title: '采购总额',
      dataIndex: 'purchaseTotal',
      key: 'purchaseTotal',
      width: 120,
      align: 'right' as const,
      sorter: (a: SupplierStat, b: SupplierStat) => a.purchaseTotal - b.purchaseTotal,
      render: (val: number) => <Text>¥{val.toFixed(2)}</Text>
    },
    {
      title: '已付金额',
      dataIndex: 'paidTotal',
      key: 'paidTotal',
      width: 120,
      align: 'right' as const,
      render: (val: number) => <Text type="success">¥{val.toFixed(2)}</Text>
    },
    {
      title: '应付余额',
      dataIndex: 'balance',
      key: 'balance',
      width: 130,
      align: 'right' as const,
      sorter: (a: SupplierStat, b: SupplierStat) => a.balance - b.balance,
      defaultSortOrder: 'descend' as const,
      render: (val: number, record: SupplierStat) => {
        const percent = record.purchaseTotal > 0 ? (record.paidTotal / record.purchaseTotal * 100) : 100;
        return (
          <div>
            {val > 0 ? <Text type="danger" strong>¥{val.toFixed(2)}</Text> : val < 0 ? <Tooltip title="预付款"><Text type="warning">-¥{Math.abs(val).toFixed(2)}</Text></Tooltip> : <Text type="success">¥0.00</Text>}
            <Progress percent={percent} size="small" showInfo={false} strokeColor={percent >= 100 ? '#52c41a' : (percent >= 50 ? '#faad14' : '#ff4d4f')} style={{ marginTop: 4 }} />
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
        if (status === 'payable') {
          badgeClass = 'pill-badge-error';
          text = '有应付';
        }
        if (status === 'prepaid') {
          badgeClass = 'pill-badge-warning';
          text = '有预付';
        }
        if (status === 'clear') {
          badgeClass = 'pill-badge-success';
        }

        return <Tag className={`pill-badge ${badgeClass}`}>{text}</Tag>;
      }
    },
    {
      title: '应付期限',
      key: 'dueDate',
      width: 150,
      render: (_value: unknown, record: SupplierStat) =>
        renderFinanceDueCell(record, handleViewDetail)
    },
    {
      title: '操作',
      key: 'action',
      width: 200,
      render: (_value: unknown, record: SupplierStat) => (
        <Space>
          <Tooltip title="查看详情"><Button type="link" size="small" icon={<EyeOutlined />} onClick={() => handleViewDetail(record)}>详情</Button></Tooltip>
          <Tooltip title={record.balance <= 0 ? '没有应付款' : ''}>
            <Button type="primary" size="small" danger={record.balance > 0} icon={<DollarOutlined />} onClick={() => handlePay(record)} disabled={record.balance <= 0 || !canPay}>付款</Button>
          </Tooltip>
          {record.balance > 0 && canPay && <Tooltip title="全额付款"><Button type="link" size="small" icon={<CheckCircleOutlined />} onClick={() => handleQuickPayAll(record)}>全付</Button></Tooltip>}
        </Space>
      )
    }
  ], [canPay, handleQuickPayAll, handlePay, handleViewDetail]);

  const paidPercent = displayStats.totalPurchase > 0 ? (displayStats.totalPaid / displayStats.totalPurchase * 100).toFixed(1) : '100';

  return (
    <ManagementWorkspace title="应付账款" description="查看供应商应付余额，跟进付款与账期。">
      <Row gutter={0} className="management-metrics finance-summary">
        <Col xs={12} lg={6}>
          <MetricCard
            title="采购总额"
            value={displayStats.totalPurchase}
            prefix="¥"
            precision={2}
            icon={<ShopOutlined />}
            tone="primary"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="已付款金额"
            value={displayStats.totalPaid}
            prefix="¥"
            precision={2}
            suffix={<span className="finance-summary-percentage"> ({paidPercent}%)</span>}
            icon={<BankOutlined />}
            tone="success"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="应付账款余额"
            value={displayStats.totalPayable}
            prefix="¥"
            precision={2}
            icon={<WalletOutlined />}
            tone="warning"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="有应付供应商"
            value={displayStats.hasPayableCount}
            suffix={` / ${displayStats.supplierCount}`}
            icon={<ExclamationCircleOutlined />}
            tone="warning"
          />
        </Col>
      </Row>

      {routePayableBucket && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={`当前账期筛选：${activePayableBucketLabel}`}
          description={`已按账期分组筛出 ${filteredData.length} 个供应商，可继续查看详情或直接付款。`}
          action={
            <Button size="small" type="link" onClick={handleClearPayableBucket}>
              清除筛选
            </Button>
          }
        />
      )}

      <div className="finance-register">
        <section className="management-filter-panel finance-filters" aria-label="应付账款筛选">
          <div className="management-filter-row">
            <Input className="management-keyword" aria-label="搜索供应商" placeholder="搜索供应商名称/编码/电话" allowClear value={keyword} onChange={(e) => setKeyword(e.target.value)} onPressEnter={fetchData} prefix={<SearchOutlined />} />
            <Select className="management-status-filter" aria-label="应付状态" placeholder="应付状态" allowClear value={statusFilter || undefined} onChange={(value) => setStatusFilter(value || '')} options={[{ value: 'payable', label: '有应付' }, { value: 'prepaid', label: '有预付' }, { value: 'clear', label: '已结清' }]} />
            <Space size={10}>
              <Button icon={<SearchOutlined />} onClick={fetchData}>搜索</Button>
              <Button icon={<ReloadOutlined />} onClick={() => { setKeyword(''); setStatusFilter(''); }}>重置</Button>
            </Space>
          </div>
        </section>
        <ManagementTable heading="供应商账款" count={filteredData.length} scroll={{ x: 1400 }} columns={columns} dataSource={filteredData} rowKey="id" loading={loading} size="middle" pagination={{ showSizeChanger: true, showQuickJumper: true, showTotal: (total) => `共 ${total} 个供应商` }} />
      </div>


      <Suspense fallback={null}>
        <PayablePaymentModal session={session} />

        <PayableDetailDrawer supplier={detailSupplier} canPay={canPay}
          onClose={() => setDetailSupplier(null)} onPay={handlePay} />
      </Suspense>
    </ManagementWorkspace>
  );
};

export default Payable;
