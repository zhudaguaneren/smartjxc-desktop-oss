import { ManagementMetricCard as MetricCard, ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import React, { useState, useEffect, useCallback } from 'react';
import { Button, Space, Input, Select, DatePicker, Tag, message, Row, Col, Dropdown, Modal, Typography, Tooltip } from 'antd';
import type { MenuProps, TableProps } from 'antd';
import type { RangePickerProps } from 'antd/es/date-picker';
import type { ColumnsType } from 'antd/es/table';
import {
  PlusOutlined,
  SearchOutlined,
  EyeOutlined,
  EditOutlined,
  DeleteOutlined,
  FileDoneOutlined,
  ReloadOutlined,
  FileTextOutlined,
  DollarOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  MoreOutlined,
  CloseOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs, { type Dayjs } from 'dayjs';
import {
  quoteService,
  type QuoteConversionResult,
  type QuoteListPayload,
  type QuoteOrder as Quote,
  type QuoteSummaryStats as SummaryStats,
} from '../../services/quotes';
import { QUOTE_STATUS_CONFIG } from '../../constants/order-status';
import { useUserStore } from '../../stores/userStore';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useTablePreferences } from '../../hooks/useTablePreferences';
import { clientLogger } from '../../utils/logger';
import { QUOTE_CANCEL_REASON_CONFIG } from '@shared/constants/quote.ts';
import './Quotes.css';

const { RangePicker } = DatePicker;
const { Text } = Typography;

type DateRange = [Dayjs, Dayjs];

type QuoteErrorShape = {
  message?: string;
  response?: {
    data?: {
      message?: string;
    };
  };
};

const getQuoteErrorMessage = (error: unknown, fallbackMessage: string) => {
  if (typeof error === 'object' && error !== null) {
    const typedError = error as QuoteErrorShape;
    if (typedError.response?.data?.message) {
      return typedError.response.data.message;
    }
    if (typedError.message) {
      return typedError.message;
    }
  }
  return fallbackMessage;
};

// 状态配置
const statusConfig = QUOTE_STATUS_CONFIG;
const cancelReasonOptions = Object.entries(QUOTE_CANCEL_REASON_CONFIG).map(([value, config]) => ({
  value,
  label: config.text,
}));

// 快捷日期范围
const datePresets: Array<{ label: string; value: DateRange }> = [
  { label: '今天', value: [dayjs().startOf('day'), dayjs().endOf('day')] },
  { label: '昨天', value: [dayjs().subtract(1, 'day').startOf('day'), dayjs().subtract(1, 'day').endOf('day')] },
  { label: '近7天', value: [dayjs().subtract(7, 'day').startOf('day'), dayjs().endOf('day')] },
  { label: '近30天', value: [dayjs().subtract(30, 'day').startOf('day'), dayjs().endOf('day')] },
  { label: '本月', value: [dayjs().startOf('month'), dayjs().endOf('month')] },
  { label: '上月', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
];

const QuoteList: React.FC = () => {
  const navigate = useNavigate();
  const [modal, contextHolder] = Modal.useModal();
  const { hasPermission } = useUserStore();
  const canCreateQuote = hasPermission('quotes:create');
  const canEditQuote = hasPermission('quotes:edit');
  const canDeleteQuote = hasPermission('quotes:delete');
  const canConvertQuote = hasPermission('quotes:convert');
  const [loading, setLoading] = useState(false);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const { defaultPageSize, stickyHeader, rememberPageSize } = useTablePreferences('quotes');
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const latestRequest = useLatestRequest();

  // 筛选条件
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>();
  const [dateRange, setDateRange] = useState<DateRange | null>(null);

  const [hasServerSummary, setHasServerSummary] = useState(true);

  // 汇总统计
  const [summaryStats, setSummaryStats] = useState<SummaryStats>({
    totalCount: 0,
    totalAmount: 0,
    draftCount: 0,
    acceptedCount: 0
  });

  const fetchQuotes = useCallback(async (overrides?: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    statusFilter?: string | null;
    dateRange?: DateRange | null;
  }) => {
    const nextPage = overrides?.page ?? page;
    const nextPageSize = overrides?.pageSize ?? pageSize;
    const nextKeyword = overrides?.keyword ?? keyword;
    const nextStatusFilter = overrides && 'statusFilter' in overrides
      ? overrides.statusFilter
      : statusFilter;
    const nextDateRange = overrides && 'dateRange' in overrides
      ? overrides.dateRange
      : dateRange;

    setLoading(true);
    const result = await latestRequest.run(
      async () => {
        const params: NonNullable<Parameters<typeof quoteService.getQuotes>[0]> = {
          page: nextPage,
          pageSize: nextPageSize,
        };
        if (nextKeyword) params.keyword = nextKeyword;
        if (nextStatusFilter) params.status = nextStatusFilter;
        if (nextDateRange && nextDateRange[0]) params.startDate = nextDateRange[0].format('YYYY-MM-DD');
        if (nextDateRange && nextDateRange[1]) params.endDate = nextDateRange[1].format('YYYY-MM-DD');

        return quoteService.getQuotes(params);
      },
      (res) => {
        const responseData: QuoteListPayload | undefined = res.data;
        const list = responseData?.list || [];
        setQuotes(list);
        setTotal(responseData?.total || 0);

        setHasServerSummary(Boolean(responseData?.summary));
        if (responseData?.summary) {
          setSummaryStats(responseData.summary);
        } else {
          setSummaryStats({
            totalCount: responseData?.total || 0,
            totalAmount: list.reduce((sum: number, item: Quote) => sum + Number(item.totalAmount || 0), 0),
            draftCount: list.filter((item: Quote) => item.status === 'draft').length,
            acceptedCount: list.filter((item: Quote) => item.status === 'accepted' || item.status === 'converted').length
          });
        }
      },
      (_error) => {
        clientLogger.error('获取报价单列表失败:', _error);
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [dateRange, keyword, latestRequest, page, pageSize, statusFilter]);

  useEffect(() => {
    fetchQuotes();
  }, [fetchQuotes]);

  const handleSearch = () => {
    setPage(1);
    fetchQuotes({ page: 1 });
  };

  const handleReset = () => {
    setKeyword('');
    setStatusFilter(undefined);
    setDateRange(null);
    setPage(1);
    fetchQuotes({ page: 1, keyword: '', statusFilter: null, dateRange: null });
  };

  const handleDelete = async (id: number) => {
    modal.confirm({
      title: '确认删除',
      content: '确定要删除该报价单吗？此操作不可恢复。',
      okText: '确认',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          await quoteService.deleteQuote(id);
          message.success('删除成功');
          fetchQuotes();
        } catch (_error) {
          message.error('删除失败');
        }
      }
    });
  };

  const handleConvert = async (id: number) => {
    modal.confirm({
      title: '确认转换',
      content: '确定要将此报价单转换为销售单吗？',
      okText: '确认',
      cancelText: '取消',
      onOk: async () => {
        try {
          const res = await quoteService.convertToSalesOrder(id);
          const conversionData: QuoteConversionResult | undefined = res.data;
          message.success('转换成功');
          if (conversionData?.salesOrder?.id) {
            navigate(`/sales/${conversionData.salesOrder.id}`);
          }
        } catch (error: unknown) {
          message.error(getQuoteErrorMessage(error, '转换失败'));
        }
      }
    });
  };

  const handleCancel = async (id: number) => {
    let reasonCode = '';
    let reason = '';
    modal.confirm({
      title: '确认作废',
      content: (
        <div>
          <p>确定要作废这张报价单吗？作废后将不能继续转销售单。</p>
          <div style={{ marginBottom: 12 }}>
            <div style={{ marginBottom: 8 }}>原因分类</div>
            <Select
              style={{ width: '100%' }}
              placeholder="请选择作废原因分类"
              options={cancelReasonOptions}
              onChange={(value) => {
                reasonCode = value;
              }}
            />
          </div>
          <Input.TextArea
            placeholder="请输入补充说明（其他为必填）"
            onChange={(event) => {
              reason = event.target.value;
            }}
          />
        </div>
      ),
      okText: '确认',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        if (!reasonCode) {
          message.error('请选择作废原因分类');
          throw new Error('请选择作废原因分类');
        }

        if (reasonCode === 'other' && !reason.trim()) {
          message.error('请输入补充说明');
          throw new Error('请输入补充说明');
        }

        try {
          await quoteService.updateQuoteStatus(id, 'cancelled', reasonCode, reason);
          message.success('作废成功');
          fetchQuotes();
        } catch (error: unknown) {
          message.error(getQuoteErrorMessage(error, '作废失败'));
          throw error instanceof Error ? error : new Error('作废失败');
        }
      }
    });
  };

  const handleDateRangeChange: NonNullable<RangePickerProps['onChange']> = (dates) => {
    setPage(1);
    if (dates?.[0] && dates[1]) {
      setDateRange([dates[0], dates[1]]);
      return;
    }
    setDateRange(null);
  };

  const handleTableChange: NonNullable<TableProps<Quote>['onChange']> = (pagination, filters, _sorter, extra) => {
    if (extra.action === 'filter') {
      const status = filters.status?.[0];
      setStatusFilter(status ? String(status) : undefined);
      setPage(1);
      return;
    }
    if (extra.action === 'paginate') {
      setPage(pagination.current || 1);
      setPageSize(pagination.pageSize || defaultPageSize);
      rememberPageSize(pagination.pageSize || defaultPageSize);
    }
  };

  // 获取操作菜单
  const getActionMenuItems = (record: Quote): NonNullable<MenuProps['items']> => {
    const items: NonNullable<MenuProps['items']> = [
      {
        key: 'view',
        label: '查看详情',
        icon: <EyeOutlined />,
        onClick: () => navigate(`/quotes/${record.id}`)
      }
    ];

    if (record.status === 'draft') {
      if (canEditQuote) {
        items.push({
          key: 'edit',
          label: '编辑',
          icon: <EditOutlined />,
          onClick: () => navigate(`/quotes/edit/${record.id}`)
        });
      }
      if (canDeleteQuote) {
        if (canEditQuote) {
          items.push({ type: 'divider' });
        }
        items.push({
          key: 'delete',
          label: '删除',
          icon: <DeleteOutlined />,
          danger: true,
          onClick: () => handleDelete(record.id)
        });
      }
    }

    if (canEditQuote && (record.status === 'draft' || record.status === 'sent' || record.status === 'accepted')) {
      if (items[items.length - 1]?.type !== 'divider') {
        items.push({ type: 'divider' });
      }
      items.push({
        key: 'cancel',
        label: '作废',
        icon: <CloseOutlined />,
        danger: true,
        onClick: () => handleCancel(record.id)
      });
    }

    if (canConvertQuote && (record.status === 'sent' || record.status === 'accepted')) {
      items.push({
        key: 'convert',
        label: '转销售单',
        icon: <FileDoneOutlined />,
        onClick: () => handleConvert(record.id)
      });
    }

    return items;
  };

  const columns: ColumnsType<Quote> = [
    {
      title: '报价单号',
      dataIndex: 'quoteNo',
      key: 'quoteNo',
      width: 180,
      render: (quoteNo: string, record: Quote) => (
        <Button type="link" onClick={() => navigate(`/quotes/${record.id}`)} style={{ padding: 0 }}>
          {quoteNo}
        </Button>
      )
    },
    {
      title: '客户名称',
      dataIndex: 'customer',
      key: 'customer',
      width: 180,
      render: (customer: Quote['customer'], record: Quote) => {
        const name = customer?.shortName || customer?.name || record.snapshot_customer_name;
        const fullName = customer?.name || record.snapshot_customer_name;
        return (
          <Tooltip title={fullName}>
            <span>{name || '-'}</span>
          </Tooltip>
        );
      }
    },
    {
      title: '联系人',
      dataIndex: 'snapshot_customer_contact',
      key: 'snapshot_customer_contact',
      width: 100,
      render: (contact: string, record: Quote) => contact || record.contactPerson || record.customer?.contact || '-',
    },
    {
      title: '总金额',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 120,
      align: 'right' as const,
      render: (val: number) => (
        <Text strong className="management-amount">¥{Number(val || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
      )
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      filters: Object.entries(statusConfig).map(([key, { text }]) => ({ text, value: key })),
      filterMultiple: false,
      filteredValue: statusFilter ? [statusFilter] : null,
      render: (status: string) => {
        const config = statusConfig[status] || { text: status, color: 'default' };
        let badgeClass = 'management-status-default';
        if (status === 'accepted' || status === 'converted') badgeClass = 'management-status-success';
        if (status === 'sent') badgeClass = 'management-status-processing';
        if (status === 'rejected' || status === 'expired' || status === 'cancelled') badgeClass = 'management-status-error';

        return <Tag className={`management-status ${badgeClass}`}><span className="management-status-dot" aria-hidden="true" />{config.text}</Tag>;
      }
    },
    {
      title: '关联销售单',
      dataIndex: 'convertedOrder',
      key: 'convertedOrder',
      width: 160,
      render: (order: Quote['convertedOrder']) => {
        if (!order) return <Text type="secondary">-</Text>;
        return (
          <Button
            type="link"
            onClick={() => navigate(`/sales/${order.id}`)}
            style={{ padding: 0 }}
          >
            {order.orderNo}
          </Button>
        );
      }
    },
    {
      title: '有效期至',
      dataIndex: 'validUntil',
      key: 'validUntil',
      width: 120,
      render: (val: string) => {
        if (!val) return <Text type="secondary">-</Text>;
        const isExpired = dayjs(val).isBefore(dayjs(), 'day');
        return (
          <Tooltip title={isExpired ? '已过期' : ''}>
            <span className={isExpired ? 'quote-expired' : undefined}>
              {dayjs(val).format('YYYY-MM-DD')}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 200,
      render: (val: string) => dayjs(val).format('YYYY-MM-DD HH:mm:ss'),
    },
    {
      title: '操作',
      key: 'action',
      width: 120,
      fixed: 'right' as const,
      render: (_value: unknown, record: Quote) => (
        <Space>
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => navigate(`/quotes/${record.id}`)}
          >
            详情
          </Button>
          {getActionMenuItems(record).length > 1 && (
            <Dropdown menu={{ items: getActionMenuItems(record) }} trigger={['click']}>
              <Button type="text" size="small" aria-label={`更多操作 ${record.quoteNo}`} icon={<MoreOutlined />} />
            </Dropdown>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="management-workspace quote-workspace">
      <header className="quote-heading">
        <div className="management-page-heading">
          <h1>报价管理</h1>
          <p>查看报价单据，跟进客户反馈与销售转单。</p>
        </div>
        {canCreateQuote && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/quotes/create')}>新建报价单</Button>
        )}
      </header>
      {contextHolder}

      {/* 统计卡片 */}
      <Row gutter={0} className="management-metrics quote-summary-strip">
        <Col xs={12} lg={6}>
          <MetricCard
            title="报价单数量"
            value={summaryStats.totalCount}
            suffix=" 单"
            icon={<FileTextOutlined />}
            tone="primary" note="当前筛选范围"
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="报价总额"
            value={summaryStats.totalAmount}
            prefix="¥"
            precision={2}
            icon={<DollarOutlined />}
            tone="primary" note={hasServerSummary ? '当前筛选范围' : '当前页数据'}
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="草稿数量"
            value={summaryStats.draftCount}
            suffix=" 单"
            icon={<ClockCircleOutlined />}
            tone="accent" note={hasServerSummary ? '按关键词及日期统计' : '当前页数据'}
          />
        </Col>
        <Col xs={12} lg={6}>
          <MetricCard
            title="已接受数量"
            value={summaryStats.acceptedCount}
            suffix=" 单"
            icon={<CheckCircleOutlined />}
            tone="teal" note={hasServerSummary ? '同范围，含已转单' : '当前页数据，含已转单'}
          />
        </Col>
      </Row>

      <section className="quote-register" aria-label="报价单工作区">
        <section className="management-filter-panel quote-filters" aria-label="报价筛选与操作">
          <div className="management-filter-row">
            <Input
              className="management-keyword" aria-label="报价单号或客户名称" placeholder="报价单号 / 客户名称"
              value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }}
              onPressEnter={handleSearch} allowClear prefix={<SearchOutlined />}
            />
            <Select
              className="management-status-filter" aria-label="报价状态" placeholder="全部状态"
              value={statusFilter} onChange={(value) => { setStatusFilter(value); setPage(1); }}
              options={Object.entries(statusConfig).map(([value, { text }]) => ({ label: text, value }))} allowClear
            />
            <RangePicker
              className="management-date-filter" placeholder={['开始日期', '结束日期']}
              value={dateRange} onChange={handleDateRangeChange} presets={datePresets}
            />
            <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
          </div>
        </section>

        {/* 数据表格 */}
        <ManagementTable heading="报价单据" count={total}
          columns={columns}
          dataSource={quotes}
          rowKey="id"
          loading={loading}
          scroll={{ x: 1200 }}
          sticky={stickyHeader}
          onChange={handleTableChange}
          pagination={{
            current: page,
            total,
            pageSize,
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (total, range) => `第 ${range[0]}-${range[1]} 条，共 ${total} 条`,
          }}
          rowClassName={(record) => {
            if (record.status === 'rejected' || record.status === 'expired' || record.status === 'cancelled') return 'ant-table-row-cancelled';
            return '';
          }}
        />
      </section>
    </div>
  );
};

export default QuoteList;
