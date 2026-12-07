import { ManagementTable, ManagementMetricCard } from '../../components/Workspace/ManagementWorkspace';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Tag, Button, Space, message, Input, Select, DatePicker, Tooltip } from 'antd';
import type { RangePickerProps } from 'antd/es/date-picker';
import type { ColumnsType } from 'antd/es/table';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  PlusOutlined,
  SearchOutlined,
  ReloadOutlined,
  EyeOutlined,
  CheckCircleOutlined,
  CarOutlined,
  ClockCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  deliveryService,
  type DeliveryCreatorSummary,
  type DeliveryCustomerSummary,
  type DeliveryOrder,
  type DeliverySalesOrderSummary,
} from '../../services/deliveries';
import dayjs, { type Dayjs } from 'dayjs';
import { DELIVERY_ORDER_STATUS_CONFIG } from '../../constants/order-status';
import { useUserStore } from '../../stores/userStore';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useTablePreferences } from '../../hooks/useTablePreferences';
import { clientLogger } from '../../utils/logger';
import './DeliveryWorkspace.css';

const { RangePicker } = DatePicker;

const statusConfig = DELIVERY_ORDER_STATUS_CONFIG;
type DateRange = [Dayjs, Dayjs];

const datePresets = [
  { label: '今天', value: [dayjs().startOf('day'), dayjs().endOf('day')] as DateRange },
  {
    label: '昨天',
    value: [dayjs().subtract(1, 'day').startOf('day'), dayjs().subtract(1, 'day').endOf('day')] as DateRange,
  },
  { label: '近7天', value: [dayjs().subtract(7, 'day').startOf('day'), dayjs().endOf('day')] as DateRange },
  { label: '近30天', value: [dayjs().subtract(30, 'day').startOf('day'), dayjs().endOf('day')] as DateRange },
  { label: '本月', value: [dayjs().startOf('month'), dayjs().endOf('month')] as DateRange },
  {
    label: '上月',
    value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] as DateRange,
  },
];

const renderDeliveryStatusTag = (status: string) => {
  const config = statusConfig[status] || { text: status, color: 'default' };
  const badgeClassMap: Record<string, string | undefined> = {
    success: 'pill-badge-success',
    warning: 'pill-badge-warning',
    error: 'pill-badge-error',
  };
  const badgeClass = badgeClassMap[config.color];

  if (badgeClass) {
    return <Tag className={`pill-badge ${badgeClass}`}>{config.text}</Tag>;
  }

  return <Tag color={config.color}>{config.text}</Tag>;
};

interface DeliveryFilters {
  keyword: string;
  status?: string;
  salesOrderId?: string;
  dateRange: DateRange | null;
}

const DeliveryList: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { hasPermission } = useUserStore();
  const canManageDelivery = hasPermission('sales:edit');
  const salesOrderIdFromUrl = searchParams.get('salesOrderId');

  const [data, setData] = useState<DeliveryOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const { defaultPageSize, stickyHeader, rememberPageSize } = useTablePreferences('deliveries');
  const [pagination, setPagination] = useState({ current: 1, pageSize: defaultPageSize, total: 0 });
  const [filters, setFilters] = useState<DeliveryFilters>({
    keyword: '',
    status: undefined,
    salesOrderId: salesOrderIdFromUrl || undefined,
    dateRange: null,
  });
  const initialFiltersRef = useRef(filters);
  const latestRequest = useLatestRequest();

  const fetchData = useCallback(async (page: number, pageSize: number, appliedFilters: DeliveryFilters) => {
    setLoading(true);
    const result = await latestRequest.run(
      async () => {
        const params: NonNullable<Parameters<typeof deliveryService.getDeliveries>[0]> = { page, pageSize };
        if (appliedFilters.keyword) params.keyword = appliedFilters.keyword;
        if (appliedFilters.status) params.status = appliedFilters.status;
        if (appliedFilters.salesOrderId) params.salesOrderId = appliedFilters.salesOrderId;
        if (appliedFilters.dateRange) {
          params.startDate = appliedFilters.dateRange[0].format('YYYY-MM-DD');
          params.endDate = appliedFilters.dateRange[1].format('YYYY-MM-DD');
        }

        return deliveryService.getDeliveries(params);
      },
      (res) => {
        if (res.success && res.data) {
          setData(res.data.list);
          setPagination({
            current: res.data.page ?? page,
            pageSize: res.data.pageSize ?? pageSize,
            total: res.data.total,
          });
        }
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [latestRequest]);

  useEffect(() => {
    void fetchData(1, defaultPageSize, initialFiltersRef.current);
  }, [defaultPageSize, fetchData]);

  const handleSearch = () => {
    fetchData(1, pagination.pageSize, filters);
  };

  const handleReset = () => {
    const resetFilters: DeliveryFilters = { keyword: '', status: undefined, salesOrderId: undefined, dateRange: null };
    setFilters(resetFilters);
    fetchData(1, pagination.pageSize, resetFilters);
  };

  const handleDateChange: NonNullable<RangePickerProps['onChange']> = (value) => {
    const startDate = value?.[0];
    const endDate = value?.[1];
    if (startDate && endDate) {
      setFilters((previous) => ({ ...previous, dateRange: [startDate, endDate] }));
      return;
    }
    setFilters((previous) => ({ ...previous, dateRange: null }));
  };

  const columns: ColumnsType<DeliveryOrder> = [
    {
      title: '送货单号',
      dataIndex: 'deliveryNo',
      width: 150,
      render: (v: string, record: DeliveryOrder) => (
        <Button type="link" onClick={() => navigate(`/deliveries/${record.id}`)}>{v}</Button>
      ),
    },
    {
      title: '关联销售单',
      dataIndex: 'salesOrder',
      width: 150,
      render: (order: DeliverySalesOrderSummary | undefined) => order ? (
        <Button type="link" onClick={() => navigate(`/sales/${order.id}`)}>{order.orderNo}</Button>
      ) : '-',
    },
    {
      title: '客户',
      dataIndex: 'customer',
      width: 150,
      render: (customer: DeliveryCustomerSummary | undefined) => customer?.shortName || customer?.name || '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: renderDeliveryStatusTag,
    },
    {
      title: '预计送货日期',
      dataIndex: 'expectedDate',
      width: 120,
      render: (v: string) => v ? dayjs(v).format('YYYY-MM-DD') : '-',
    },
    {
      title: '实际送货日期',
      dataIndex: 'deliveryDate',
      width: 120,
      render: (v: string) => v ? dayjs(v).format('YYYY-MM-DD') : '-',
    },
    {
      title: '创建人',
      dataIndex: 'creator',
      width: 100,
      render: (creator: DeliveryCreatorSummary | undefined) => creator?.realName || creator?.username || '-',
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 160,
      render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm'),
    },
    {
      title: '操作',
      width: 150,
      render: (_value: unknown, record: DeliveryOrder) => (
        <Space>
          <Tooltip title="查看详情">
            <Button type="link" icon={<EyeOutlined />} onClick={() => navigate(`/deliveries/${record.id}`)}>详情</Button>
          </Tooltip>
          {canManageDelivery && record.status === 'pending' && (
            <Tooltip title="确认送达">
              <Button type="link" aria-label="确认送达" icon={<CheckCircleOutlined />} onClick={() => handleDeliver(record.id)} />
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  const handleDeliver = async (id: number) => {
    try {
      const res = await deliveryService.confirmDelivery(id);
      if (res.success) {
        message.success('送货单已确认送达');
        fetchData(pagination.current, pagination.pageSize, filters);
      }
    } catch (error) {
      clientLogger.error('确认送达失败:', error);
    }
  };

  return (
    <div className="management-workspace delivery-workspace">
      <header className="management-page-heading delivery-heading">
        <div><h1>送货管理</h1><p>查看送货单据，跟进配送与签收进度。</p></div>
        {canManageDelivery && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/deliveries/create')}>新增送货单</Button>}
      </header>
      <div className="management-delivery-metrics management-metrics delivery-summary">
        <ManagementMetricCard title="送货单数量" value={pagination.total} suffix="单" tone="primary" icon={<CarOutlined />} note="当前筛选范围" />
        <ManagementMetricCard title="待送货" value={data.filter(item => item.status === 'pending').length} suffix="单" tone="warning" icon={<ClockCircleOutlined />} note="当前页数据" />
        <ManagementMetricCard title="已送达" value={data.filter(item => item.status === 'delivered').length} suffix="单" tone="teal" icon={<CheckCircleOutlined />} note="当前页数据" />
        <ManagementMetricCard title="已取消" value={data.filter(item => item.status === 'cancelled').length} suffix="单" tone="accent" icon={<StopOutlined />} note="当前页数据" />
      </div>
      <div className="delivery-register">
        <section className="management-filter-panel delivery-filters" aria-label="送货筛选与操作">
          <div className="management-filter-row">
            <Input className="management-keyword" aria-label="搜索送货单号" placeholder="搜索送货单号" value={filters.keyword}
              onChange={(event) => setFilters((previous) => ({ ...previous, keyword: event.target.value }))}
              onPressEnter={handleSearch} allowClear prefix={<SearchOutlined />} />
            <Select className="management-status-filter" aria-label="送货状态" placeholder="全部状态" value={filters.status}
              onChange={(status) => setFilters((previous) => ({ ...previous, status }))} allowClear
              options={Object.entries(statusConfig).map(([value, { text }]) => ({ label: text, value }))} />
            <RangePicker className="management-date-filter" placeholder={['开始日期', '结束日期']} value={filters.dateRange}
              onChange={handleDateChange} presets={datePresets} />
            <Button icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
          </div>
        </section>

        <ManagementTable heading="送货单据" count={pagination.total}
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          scroll={{ x: 1200 }}
          sticky={stickyHeader}
          pagination={{
            ...pagination,
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (total, range) => `第 ${range[0]}-${range[1]} 条，共 ${total} 条`,
            onChange: (page, nextPageSize) => {
              rememberPageSize(nextPageSize);
              void fetchData(page, nextPageSize, filters);
            },
          }}
          rowClassName={(record) => (record.status === 'cancelled' ? 'ant-table-row-cancelled' : '')}
          locale={{ emptyText: '暂无送货单据' }}
        />
      </div>
    </div>
  );
};

export default DeliveryList;
