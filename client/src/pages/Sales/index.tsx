import { useOrderListActions } from '../../hooks/useOrderListActions';
import { DefaultListViewActions } from '../../components/DefaultListViewActions';
import { resolveListInitialParams } from '../../lib/listPreferences';
import { getSessionRevision, getSessionScope, isSessionCurrent, subscribeSessionChange } from '../../lib/sessionBoundary';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Alert, App, Table, Button, Space, Tag, Input, Select, Row, Col, DatePicker, Typography, Tooltip, Dropdown, Empty, Segmented } from 'antd';
import type { MenuProps } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import {
  PlusOutlined,
  SearchOutlined,
  BarChartOutlined,
  ReloadOutlined,
  EyeOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  MoreOutlined,
  DollarOutlined,
  DeleteOutlined,
  AuditOutlined,
  ShoppingOutlined,
  PayCircleOutlined,
  BankOutlined,
  FieldTimeOutlined
} from '@ant-design/icons';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  salesService,
  type SalesOrder,
  type SalesStatsPayload as SummaryStats,
} from '../../services/sales';
import { customerService, type Customer } from '../../services/customers';
import { useUserStore } from '../../stores/userStore';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useTablePreferences } from '../../hooks/useTablePreferences';
import { clientLogger } from '../../utils/logger';
import { ManagementMetricCard as MetricCard } from '../../components/Workspace/ManagementWorkspace';
import { RefinedWorkspace } from '../../components/Workspace/RefinedWorkspace';
import './SalesList.css';
import { SalesProductHistory } from './SalesProductHistory';
import { SALES_ORDER_STATUS_CONFIG } from '../../constants/order-status';

const { Text } = Typography;
const { RangePicker } = DatePicker;

// 状态配置
const statusConfig = SALES_ORDER_STATUS_CONFIG;

// 点击快捷项时再计算日期，工作区跨日或跨月后仍使用当前时间。
const datePresets = [
  { label: '今天', value: () => { const now = dayjs(); return [now.startOf('day'), now.endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '昨天', value: () => { const now = dayjs(); return [now.subtract(1, 'day').startOf('day'), now.subtract(1, 'day').endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '近7天', value: () => { const now = dayjs(); return [now.subtract(7, 'day').startOf('day'), now.endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '近30天', value: () => { const now = dayjs(); return [now.subtract(30, 'day').startOf('day'), now.endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '本月', value: () => { const now = dayjs(); return [now.startOf('month'), now.endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '上月', value: () => { const now = dayjs(); return [now.subtract(1, 'month').startOf('month'), now.subtract(1, 'month').endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
];

const splitSalesConfirmation = {
  label: '确认销售单',
  description: '确认时不会出库，实际送货时按本批数量扣减库存。',
};

const formatAmount = (value: number) => `¥${Number(value).toLocaleString('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

const renderSalesStatusTag = (status: string) => {
  const config = statusConfig[status] || { text: status, color: 'default' };
  return (
    <Tag className={`management-status management-status-${config.color}`}>
      <span className="management-status-dot" aria-hidden="true" />{config.text}
    </Tag>
  );
};


const SalesList: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { message } = App.useApp();
  const { hasPermission, isManager } = useUserStore();
  const canCreateSales = hasPermission('sales:create');
  const canApproveSales = hasPermission('sales:approve');
  const canDeleteSales = hasPermission('sales:delete');
  const canReceiveSales = hasPermission('sales:receive');
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [hasLoadedList, setHasLoadedList] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [hasLoadedStats, setHasLoadedStats] = useState(false);
  const [compact, setCompact] = useState(false);
  const [data, setData] = useState<SalesOrder[]>([]);
  const [total, setTotal] = useState(0);
  const { defaultPageSize, stickyHeader, rememberPageSize, defaultView, saveDefaultView } = useTablePreferences('sales');
  const latestRequest = useLatestRequest();
  const latestStatsRequest = useLatestRequest();
  const latestCustomersRequest = useLatestRequest();
  useEffect(() => subscribeSessionChange(() => latestStatsRequest.invalidate()), [latestStatsRequest]);
  const initialParams = resolveListInitialParams(location.search, defaultView);
  const parsePositiveInt = (value: string | null, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  };
  const parseOptionalPositiveInt = (value: string | null) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
  };
  const parseQueryDate = (value: string | null) => {
    if (!value) return null;
    const parsed = dayjs(value);
    return parsed.isValid() ? parsed : null;
  };
  const [page, setPage] = useState(() => {
    return parsePositiveInt(initialParams.get('page'), 1);
  });
  const [pageSize, setPageSize] = useState(() => {
    const nextPageSize = parsePositiveInt(initialParams.get('pageSize'), defaultPageSize);
    return [10, 20, 50, 100].includes(nextPageSize) ? nextPageSize : defaultPageSize;
  });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customersError, setCustomersError] = useState<string | null>(null);
  const [customersSessionRevision, setCustomersSessionRevision] = useState<number | null>(getSessionRevision);

  // 筛选条件
  const [keyword, setKeyword] = useState(() => initialParams.get('keyword') || '');
  const [statusFilter, setStatusFilter] = useState<string | undefined>(() => {
    const initialStatus = initialParams.get('status');
    return initialStatus && statusConfig[initialStatus] ? initialStatus : undefined;
  });
  const [customerFilter, setCustomerFilter] = useState<number | undefined>(() =>
    parseOptionalPositiveInt(initialParams.get('customerId'))
  );
  const [createdAtSort, setCreatedAtSort] = useState<'ascend' | 'descend'>(() =>
    initialParams.get('sortOrder') === 'ascend' ? 'ascend' : 'descend'
  );
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(() => {
    const startDate = parseQueryDate(initialParams.get('startDate'));
    const endDate = parseQueryDate(initialParams.get('endDate'));
    return startDate && endDate ? [startDate, endDate] : null;
  });

  const detailBackPath = useMemo(() => {
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    params.set('sortField', 'createdAt');
    params.set('sortOrder', createdAtSort);
    if (keyword.trim()) params.set('keyword', keyword.trim());
    if (statusFilter) params.set('status', statusFilter);
    if (customerFilter) params.set('customerId', String(customerFilter));
    if (dateRange && dateRange[0] && dateRange[1]) {
      params.set('startDate', dateRange[0].format('YYYY-MM-DD'));
      params.set('endDate', dateRange[1].format('YYYY-MM-DD'));
    }
    return `${location.pathname}?${params.toString()}`;
  }, [location.pathname, page, pageSize, keyword, statusFilter, customerFilter, dateRange, createdAtSort]);
  const navigateToSalesDetail = useCallback((salesId: number) => {
    navigate(`/sales/${salesId}`, { state: { from: detailBackPath } });
  }, [detailBackPath, navigate]);

  // 汇总统计
  const [summaryStats, setSummaryStats] = useState<SummaryStats>({
    totalCount: 0,
    totalAmount: 0,
    receivedAmount: 0,
    pendingAmount: 0
  });

  const fetchCustomers = useCallback(async () => {
    setCustomersLoading(true);
    setCustomersError(null);
    const result = await latestCustomersRequest.run(
      async () => {
        const response = await customerService.getAllCustomers();
        if (!response.success || !response.data) throw new Error(response.message || '加载客户选项失败');
        return response.data;
      },
      setCustomers,
      (error) => {
        clientLogger.error('加载客户选项失败:', error);
        setCustomersError(error instanceof Error ? error.message : '加载客户选项失败');
      },
    );
    if (result.isLatest) setCustomersLoading(false);
  }, [latestCustomersRequest]);

  // 订阅通知早于凭证写入 store，只失效旧结果；后续 effect 使用新会话加载。
  useEffect(() => subscribeSessionChange(({ current }) => {
    latestCustomersRequest.invalidate();
    setCustomers([]);
    setCustomersError(null);
    setCustomersLoading(false);
    setCustomersSessionRevision(current?.revision ?? null);
  }), [latestCustomersRequest]);
  useEffect(() => {
    if (customersSessionRevision !== null) void fetchCustomers();
  }, [customersSessionRevision, fetchCustomers]);

  // 获取销售统计数据（全局统计）
  const fetchStats = useCallback(async () => {
    setStatsLoading(true);
    const params: {
      keyword?: string;
      status?: string;
      customerId?: number;
      startDate?: string;
      endDate?: string;
    } = {};
    if (keyword) params.keyword = keyword;
    if (statusFilter) params.status = statusFilter;
    if (customerFilter) params.customerId = customerFilter;
    if (dateRange && dateRange[0]) params.startDate = dateRange[0].format('YYYY-MM-DD');
    if (dateRange && dateRange[1]) params.endDate = dateRange[1].format('YYYY-MM-DD');

    const result = await latestStatsRequest.run(
      async () => {
        const response = await salesService.getSalesStats(params);
        if (!response.success || !response.data) throw new Error(response.message || '获取销售统计失败');
        return response;
      },
      (res) => {
        if (res.success && res.data) {
          setSummaryStats(res.data);
          setHasLoadedStats(true);
          setStatsError(null);
        }
      },
      (error) => {
        clientLogger.error('获取销售统计失败:', error);
        setStatsError(error instanceof Error ? error.message : '获取销售统计失败');
      },
    );
    if (result.isLatest) setStatsLoading(false);
  }, [keyword, statusFilter, customerFilter, dateRange, latestStatsRequest]);

  // 获取销售单列表
  const fetchData = useCallback(async (overrides?: {
    page?: number;
    pageSize?: number;
  }) => {
    const nextPage = overrides?.page ?? page;
    const nextPageSize = overrides?.pageSize ?? pageSize;

    setLoading(true);
    const result = await latestRequest.run(
      async () => {
        const params: {
          page: number;
          pageSize: number;
          keyword?: string;
          status?: string;
          customerId?: number;
          startDate?: string;
          endDate?: string;
          sortField: 'createdAt';
          sortOrder: 'ascend' | 'descend';
        } = { page: nextPage, pageSize: nextPageSize, sortField: 'createdAt', sortOrder: createdAtSort };
        if (keyword) params.keyword = keyword;
        if (statusFilter) params.status = statusFilter;
        if (customerFilter) params.customerId = customerFilter;
        if (dateRange && dateRange[0]) params.startDate = dateRange[0].format('YYYY-MM-DD');
        if (dateRange && dateRange[1]) params.endDate = dateRange[1].format('YYYY-MM-DD');

        const response = await salesService.getSalesOrders(params);
        if (!response.success || !response.data) throw new Error(response.message || '获取销售单列表失败');
        return response;
      },
      (res) => {
        if (res.success && res.data) {
          setData(res.data.list);
          setTotal(res.data.total);
          setHasLoadedList(true);
          setListError(null);
        }
      },
      (error) => {
        clientLogger.error('获取销售单列表失败:', error);
        setListError(error instanceof Error ? error.message : '获取销售单列表失败');
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [customerFilter, dateRange, keyword, latestRequest, page, pageSize, statusFilter, createdAtSort]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  // 搜索处理
  const handleSearch = () => {
    setPage(1);
    fetchData({ page: 1 });
  };

  // 重置筛选
  const handleReset = () => {
    setKeyword('');
    setStatusFilter(undefined);
    setCustomerFilter(undefined);
    setDateRange(null);
    setPage(1);
  };

  const ensureCurrentList = () => {
    if (listError) throw new Error('请先重试刷新列表后操作');
  };
  const { confirmOrder: handleConfirm, cancelOrder: handleCancel, deleteOrder: handleDelete,
    isLocked, isRunning, confirmationModal } = useOrderListActions({
    kind: 'sales',
    confirm: (id, expectedOrderNo) => {
      ensureCurrentList();
      if (typeof expectedOrderNo !== 'string' || !expectedOrderNo.trim() || Array.from(expectedOrderNo).length > 50) {
        throw new Error('销售单号不可用，请刷新列表后重试');
      }
      return salesService.confirmSalesOrder(id, { silentError: true }, expectedOrderNo);
    },
    cancel: (id) => { ensureCurrentList(); return salesService.cancelSalesOrder(id); },
    delete: (id) => { ensureCurrentList(); return salesService.deleteSalesOrder(id); },
    refresh: fetchData,
  });

  const handleSalesConfirmation = useCallback((record: SalesOrder) => {
    if (!useUserStore.getState().hasPermission('sales:approve')) return;
    const orderNo = record.orderNo;
    if (typeof orderNo !== 'string' || !orderNo.trim() || Array.from(orderNo).length > 50) {
      message.warning('销售单号不可用，请刷新列表后重试');
      return;
    }
    const session = getSessionScope();
    const canSubmit = () => {
      const state = useUserStore.getState();
      return isSessionCurrent(session) && Boolean(state.token) && state.hasPermission('sales:approve');
    };
    if (canSubmit()) handleConfirm(record.id, {
      orderNo,
      canSubmit,
      presentation: record.needSplitDelivery ? splitSalesConfirmation : undefined,
    });
  }, [handleConfirm, message]);

  // 获取操作菜单
  const getActionMenuItems = useCallback((record: SalesOrder): NonNullable<MenuProps['items']> => {

    const items: NonNullable<MenuProps['items']> = [
      {
        key: 'view',
        label: '查看详情',
        icon: <EyeOutlined />,
        onClick: () => navigateToSalesDetail(record.id)
      }
    ];

    if (record.status === 'draft') {
      if (canApproveSales) {
        items.push({
          key: 'confirm',
          disabled: Boolean(listError) || isLocked(record.id),
          label: record.needSplitDelivery ? splitSalesConfirmation.label : '确认出库',
          icon: <CheckCircleOutlined />,
          onClick: () => handleSalesConfirmation(record)
        });
      }

      if (canDeleteSales || canApproveSales) {
        items.push({ type: 'divider' });
      }

      if (canDeleteSales) {
        items.push({
          key: 'delete',
          disabled: Boolean(listError) || isLocked(record.id),
          label: '删除',
          icon: <DeleteOutlined />,
          danger: true,
          onClick: () => handleDelete(record)
        });
      }

      if (canApproveSales) {
        items.push({
          key: 'cancel',
          disabled: Boolean(listError) || isLocked(record.id),
          label: '作废',
          icon: <CloseCircleOutlined />,
          danger: true,
          onClick: () => handleCancel(record)
        });
      }
    }

    if (
      canReceiveSales &&
      record.status === 'completed' &&
      Number(record.totalAmount) > Number(record.receivedAmount)
    ) {
      items.push({
        key: 'receive',
        label: '记录收款',
        icon: <DollarOutlined />,
        onClick: () => navigateToSalesDetail(record.id)
      });
    }

    return items;
  }, [canApproveSales, canDeleteSales, canReceiveSales, handleCancel, handleDelete, handleSalesConfirmation, isLocked, listError, navigateToSalesDetail]);

  // 表格列定义
  const columns = useMemo<ColumnsType<SalesOrder>>(() => [
    {
      title: '销售单号',
      dataIndex: 'orderNo',
      key: 'orderNo',
      width: 180,
      ellipsis: true,
      render: (orderNo: string, record: SalesOrder) => (
        <Space direction="vertical" size={2}>
          <Tooltip title={orderNo}>
            <Button type="link" onClick={() => navigateToSalesDetail(record.id)} style={{ padding: 0 }}>
              {orderNo}
            </Button>
          </Tooltip>
        </Space>
      )
    },
    {
      title: '客户',
      dataIndex: 'customer',
      key: 'customer',
      width: 130,
      ellipsis: true,
      render: (customer?: Customer) => (
        customer ? (
        <Tooltip title={customer.name}>
          <span>{customer.shortName || customer.name}</span>
        </Tooltip>
        ) : <Text type="secondary">-</Text>
      )
    },
    {
      title: '关联报价单',
      dataIndex: ['quote', 'quoteNo'],
      key: 'quoteNo',
      width: 160,
      ellipsis: true,
      render: (_quoteNo: string, record: SalesOrder) => {
        if (!record.quote) return <Text type="secondary">-</Text>;

        return (
          <Tooltip title={record.quote.quoteNo}>
            <Button
              type="link"
              size="small"
              onClick={() => navigate(`/quotes/${record.quote?.id}`)}
              style={{ padding: 0 }}
            >
              {record.quote.quoteNo}
            </Button>
          </Tooltip>
        );
      }
    },
    {
      title: '总金额',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 130,
      align: 'right' as const,
      render: (value: number, record: SalesOrder) => {
        const returnedAmount = Number(record.returnedAmount) || 0;
        const effectiveAmount = Number(value) - returnedAmount;

        return (
          <Space direction="vertical" size={0} style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Text strong className="management-amount">{formatAmount(effectiveAmount)}</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {record.status === 'draft' ? '草稿预计' : returnedAmount > 0 ? `退货 ${formatAmount(returnedAmount)}` : '实际成交'}
            </Text>
          </Space>
        );
      }
    },
    {
      title: '收款状态',
      dataIndex: 'receivedAmount',
      key: 'receivedAmount',
      width: 150,
      align: 'right' as const,
      render: (receivedAmount: number, record: SalesOrder) => {
        const totalAmount = Number(record.totalAmount);
        const received = Number(receivedAmount);
        const unpaid = totalAmount - received;
        const percent = totalAmount > 0 ? Math.round((received / totalAmount) * 100) : 0;

        if (record.status === 'draft') {
          return (
            <Space direction="vertical" size={0} style={{ display: 'flex', alignItems: 'flex-end' }}>
              <Tag>草稿未入账</Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>预计未收 {formatAmount(unpaid)}</Text>
            </Space>
          );
        }

        if (received >= totalAmount) {
          return (
            <Space direction="vertical" size={0} style={{ display: 'flex', alignItems: 'flex-end' }}>
              <Tag className="pill-badge pill-badge-success">已收清</Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>到账 {formatAmount(received)}</Text>
            </Space>
          );
        }

        if (received > 0) {
          return (
            <Space direction="vertical" size={0} style={{ display: 'flex', alignItems: 'flex-end' }}>
              <Tag className="pill-badge pill-badge-warning">收回 {percent}%</Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>待收 {formatAmount(unpaid)}</Text>
            </Space>
          );
        }

        return (
          <Space direction="vertical" size={0} style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Tag>未收款</Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>待收 {formatAmount(totalAmount)}</Text>
          </Space>
        );
      }
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 112,
      filters: Object.entries(statusConfig).map(([key, { text }]) => ({ text, value: key })),
      filterMultiple: false,
      filteredValue: statusFilter ? [statusFilter] : null,
      render: (status: string) => renderSalesStatusTag(status),
    },
    {
      title: '制单人员',
      dataIndex: 'creator',
      key: 'creator',
      width: 110,
      render: (creator: SalesOrder['creator']) => {
        const primary = creator?.realName || creator?.username || '-';
        const secondary = creator?.realName && creator?.username && creator.realName !== creator.username ? creator.username : '';

        return (
          <Space direction="vertical" size={0}>
            <span>{primary}</span>
            {secondary ? <Text type="secondary" style={{ fontSize: 12 }}>{secondary}</Text> : null}
          </Space>
        );
      }
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 130,
      render: (value: string) => (
        <Space direction="vertical" size={0}>
          <span>{dayjs(value).format('YYYY-MM-DD')}</span>
          <Text type="secondary" style={{ fontSize: 12 }}>{dayjs(value).format('HH:mm:ss')}</Text>
        </Space>
      ),
      sorter: true,
      sortOrder: createdAtSort,
      sortDirections: ['ascend', 'descend', 'ascend'],
    },
    {
      title: '操作',
      key: 'action',
      width: 120,
      fixed: 'right' as const,
      render: (_value: unknown, record: SalesOrder) => (
        <Space>
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => navigateToSalesDetail(record.id)}
          >
            详情
          </Button>
          {getActionMenuItems(record).length > 1 && (
            <Dropdown menu={{ items: getActionMenuItems(record) }} trigger={['click']}>
              <Button type="text" size="small" aria-label={`更多操作 ${record.orderNo}`} loading={isRunning(record.id)} disabled={isLocked(record.id)} icon={<MoreOutlined />} />
            </Dropdown>
          )}
        </Space>
      ),
    },
  ], [getActionMenuItems, isLocked, isRunning, navigate, navigateToSalesDetail, statusFilter, createdAtSort]);

  const hasFilters = Boolean(keyword || customerFilter || statusFilter || dateRange);
  const statsNote = statsError ? '上次成功统计' : statsLoading ? '正在更新统计…' : '当前筛选范围';

  return (
    <RefinedWorkspace className="management-workspace sales-workspace">
      <header className="management-page-heading sales-heading">
        <div>
          <h1>销售管理</h1>
          <p>查看销售单据，跟进订单与收款。</p>
        </div>
        {canCreateSales && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/sales/create')}>
            新增销售单
          </Button>
        )}
      </header>


      {isManager() && (
        <section className="sales-summary-section" aria-label="销售汇总" aria-busy={statsLoading}>
        <Alert className="sales-load-feedback" type="info" role="note" showIcon
          message="订单金额与预计未收包含当前筛选内的草稿，草稿未入账。"
          description="实际应收请到财务收款管理查看。"
          action={hasPermission('finance:view') ? <Link to="/finance?tab=receivable">查看实际应收</Link> : undefined} />
        {statsError && <Alert className="sales-load-feedback" type="error" showIcon message="销售汇总加载失败"
          description={hasLoadedStats ? '当前显示上次成功的统计，可能不符合最新筛选条件。' : '尚未获取销售汇总，请重试。'}
          action={<Button onClick={() => void fetchStats()} loading={statsLoading}>重试汇总</Button>} />}
        {!hasLoadedStats && !statsError && <div className="sales-summary-loading" role="status">正在加载销售汇总…</div>}
        {hasLoadedStats && <Row gutter={[0, 0]} className="management-metrics sales-summary">
          <Col xs={12} lg={6}>
            <MetricCard
              title="销售单数量"
              value={summaryStats.totalCount}
              suffix=" 单"
              icon={<ShoppingOutlined />}
              tone="primary" note={statsNote}
            />
          </Col>
          <Col xs={12} lg={6}>
            <MetricCard
              title="订单金额"
              value={summaryStats.totalAmount}
              prefix="¥"
              precision={2}
              icon={<PayCircleOutlined />}
              tone="primary" note={statsNote}
            />
          </Col>
          <Col xs={12} lg={6}>
            <MetricCard
              title="已收金额"
              value={summaryStats.receivedAmount}
              prefix="¥"
              precision={2}
              icon={<BankOutlined />}
              tone="teal" note={statsNote}
            />
          </Col>
          <Col xs={12} lg={6}>
            <MetricCard
              title="订单预计未收"
              value={summaryStats.pendingAmount}
              prefix="¥"
              precision={2}
              icon={<FieldTimeOutlined />}
              tone="warning" note={statsNote}
            />
          </Col>
        </Row>}
        </section>
      )}

      <section className="management-table-panel" aria-label="销售单据列表">
        <div className="management-table-heading">
          <div>
            <h2>销售单据</h2>
            <span aria-live="polite">{hasLoadedList ? `${total} 条记录${listError ? ' · 上次成功结果' : hasFilters ? ' · 已筛选' : ''}` : listError ? '记录加载失败' : loading ? '正在获取记录' : '尚未获取记录'}</span>
            {hasFilters && <Button size="small" type="link" onClick={handleReset}>清除筛选</Button>}
          </div>
          <Space className="sales-view-actions" wrap size={12}>
            <DefaultListViewActions search={detailBackPath.split("?")[1] || ""} defaultView={defaultView} onSave={saveDefaultView} />
            <Segmented
              aria-label="表格密度"
              size="small"
              options={['舒适', '紧凑']}
              value={compact ? '紧凑' : '舒适'}
              onChange={(value) => setCompact(value === '紧凑')}
            />
          </Space>
        </div>
        <section className="management-filter-panel sales-filters" aria-label="销售筛选与操作">
          {customersError && <Alert className="sales-load-feedback" type="error" showIcon message="客户选项加载失败"
            description="客户筛选选项暂不可用，请重试；销售单据仍可查看。"
            action={<Button onClick={() => void fetchCustomers()} loading={customersLoading}>重试客户选项</Button>} />}
          {customersLoading && <div role="status">正在加载客户选项…</div>}
          <div className="management-filter-row">
            <Input
              className="management-keyword"
              aria-label="销售单号或客户名称"
              placeholder="销售单号 / 客户名称"
              value={keyword}
              onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
              onPressEnter={handleSearch}
              allowClear
              prefix={<SearchOutlined />}
            />
            <Select
              className="management-customer-filter"
              aria-label="选择客户"
              aria-busy={customersLoading}
              loading={customersLoading}
              placeholder="选择客户"
              value={customerFilter}
              onChange={(value) => { setCustomerFilter(value); setPage(1); }}
              options={customers.map(c => ({ label: c.shortName || c.name, value: c.id }))}
              allowClear
              showSearch
              optionFilterProp="label"
            />
            <Select
              className="management-status-filter"
              aria-label="销售状态"
              placeholder="全部状态"
              value={statusFilter}
              onChange={(value) => { setStatusFilter(value); setPage(1); }}
              options={Object.entries(statusConfig).map(([value, { text }]) => ({ label: text, value }))}
              allowClear
            />
            <RangePicker
              className="management-date-filter"
              placeholder={['开始日期', '结束日期']}
              value={dateRange}
              onChange={(dates) => { setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null); setPage(1); }}
              presets={datePresets}
            />
            <Button icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
          </div>
          <div className="management-actions-row">
            <Space wrap size={8}>
              {hasPermission('sales:report') && (
                <Button icon={<BarChartOutlined />} onClick={() => navigate('/sales/report')}>销售报表</Button>
              )}
              {hasPermission('sales:view') && (
                <Button icon={<AuditOutlined />} onClick={() => navigate('/sales/reconciliation')}>销售对账</Button>
              )}
            </Space>
            <SalesProductHistory />
          </div>
        </section>
        {listError && <Alert className="sales-load-feedback sales-list-feedback" type="error" showIcon message="销售列表加载失败"
          description={hasLoadedList ? '当前保留上次成功的列表，可能不符合最新筛选条件。请先重试刷新列表后操作，仍可查看详情。' : '尚未获取销售单据，请重试。'}
          action={<Button onClick={() => void fetchData()} loading={loading}>重试列表</Button>} />}
        <Table
          className={compact ? 'management-table management-table-compact' : 'management-table'}
          size={compact ? 'small' : 'middle'}
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          onChange={(_, filters, sorter, extra) => {
            if (extra.action === 'sort') {
              const activeSorter = Array.isArray(sorter) ? sorter[0] : sorter;
              setCreatedAtSort(activeSorter?.order === 'ascend' ? 'ascend' : 'descend');
              setPage(1);
              return;
            }
            if (extra.action !== 'filter') return;
            const rawStatus = filters.status;
            const nextStatus = Array.isArray(rawStatus) && rawStatus.length > 0 ? String(rawStatus[0]) : undefined;
            setStatusFilter(nextStatus);
            setPage(1);
          }}
          scroll={{ x: 1520 }}
          sticky={stickyHeader}
          pagination={{
            current: page,
            total,
            pageSize,
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (totalCount, range) => `第 ${range[0]}-${range[1]} 条，共 ${totalCount} 条`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPage);
              setPageSize(nextPageSize);
              rememberPageSize(nextPageSize);
            }
          }}
          rowClassName={(record) => (record.status === 'cancelled' ? 'ant-table-row-cancelled' : '')}
          locale={{ emptyText: listError ? '销售单据暂不可用' : loading ? '正在加载销售单据…' : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={hasFilters ? '没有匹配的销售单据' : '暂无销售单据'}>
              {hasFilters && <Button onClick={handleReset}>清除筛选</Button>}
            </Empty>
          ) }}
        />

      </section>

      {confirmationModal}
    </RefinedWorkspace>
  );
};

export default SalesList;
