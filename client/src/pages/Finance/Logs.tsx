import React, { useEffect, useState, useCallback } from 'react';
import {
  Table, Button, Space, Card, Tag, Select, Row, Col,
  DatePicker, Typography, Statistic, Tooltip
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import {
  SearchOutlined,
  ReloadOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  SwapOutlined,
  UserOutlined,
  ShopOutlined
} from '@ant-design/icons';
import { financeService, type FinanceLog } from '../../services/finances';
import { customerService, type Customer } from '../../services/customers';
import { supplierService, type Supplier } from '../../services/suppliers';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useTablePreferences } from '../../hooks/useTablePreferences';
import { clientLogger } from '../../utils/logger';

const { Text } = Typography;
const { RangePicker } = DatePicker;

// 快捷日期范围
const datePresets = [
  { label: '今天', value: [dayjs().startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '昨天', value: [dayjs().subtract(1, 'day').startOf('day'), dayjs().subtract(1, 'day').endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '近7天', value: [dayjs().subtract(7, 'day').startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '近30天', value: [dayjs().subtract(30, 'day').startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '本月', value: [dayjs().startOf('month'), dayjs().endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '上月', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs] },
];

// 类型配置
const typeConfig: Record<string, { text: string; color: string; icon: React.ReactNode }> = {
  receivable: { text: '应收', color: 'orange', icon: <ArrowDownOutlined /> },
  payable: { text: '应付', color: 'volcano', icon: <ArrowUpOutlined /> },
  receive: { text: '收款', color: 'green', icon: <ArrowDownOutlined /> },
  pay: { text: '付款', color: 'red', icon: <ArrowUpOutlined /> },
};

// 目标类型配置
const targetTypeConfig: Record<string, { text: string; icon: React.ReactNode }> = {
  customer: { text: '客户', icon: <UserOutlined /> },
  supplier: { text: '供应商', icon: <ShopOutlined /> },
};

interface SummaryStats {
  totalCount: number;
  totalReceive: number;
  totalPay: number;
  netAmount: number;
}

type PartySummary = {
  name: string;
  shortName?: string;
  code?: string;
};

const buildPartyMap = <T extends { id: number; name: string; code?: string }>(
  records: T[],
  getShortName?: (record: T) => string | undefined,
): Record<number, PartySummary> =>
  records.reduce<Record<number, PartySummary>>((accumulator, record) => {
    accumulator[record.id] = {
      name: record.name,
      shortName: getShortName?.(record),
      code: record.code,
    };
    return accumulator;
  }, {});

const FinanceLogs: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<FinanceLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const { defaultPageSize, stickyHeader, rememberPageSize } = useTablePreferences('finance-logs');
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const latestRequest = useLatestRequest();

  // 筛选条件
  const [typeFilter, setTypeFilter] = useState<string>();
  const [targetTypeFilter, setTargetTypeFilter] = useState<string>();
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null);

  // 汇总统计
  const [summaryStats, setSummaryStats] = useState<SummaryStats>({
    totalCount: 0,
    totalReceive: 0,
    totalPay: 0,
    netAmount: 0
  });

  // 客户和供应商列表（用于显示名称）
  const [customers, setCustomers] = useState<Record<number, PartySummary>>({});
  const [suppliers, setSuppliers] = useState<Record<number, PartySummary>>({});

  // 加载客户和供应商数据
  useEffect(() => {
    const loadMasterData = async () => {
      try {
        const [customersRes, suppliersRes] = await Promise.all([
          customerService.getAllCustomers(),
          supplierService.getAllSuppliers()
        ]);

        if (customersRes.success && customersRes.data) {
          setCustomers(buildPartyMap<Customer>(customersRes.data, customer => customer.shortName));
        }

        if (suppliersRes.success && suppliersRes.data) {
          setSuppliers(buildPartyMap<Supplier>(suppliersRes.data));
        }
      } catch (error) {
        clientLogger.error('加载主数据失败:', error);
      }
    };
    void loadMasterData();
  }, []);

  // 获取财务流水列表
  const fetchData = useCallback(async (overrides?: {
    page?: number;
    pageSize?: number;
    typeFilter?: string | null;
    targetTypeFilter?: string | null;
    dateRange?: [dayjs.Dayjs, dayjs.Dayjs] | null;
  }) => {
    const nextPage = overrides?.page ?? page;
    const nextPageSize = overrides?.pageSize ?? pageSize;
    const nextTypeFilter = overrides && 'typeFilter' in overrides
      ? overrides.typeFilter
      : typeFilter;
    const nextTargetTypeFilter = overrides && 'targetTypeFilter' in overrides
      ? overrides.targetTypeFilter
      : targetTypeFilter;
    const nextDateRange = overrides && 'dateRange' in overrides
      ? overrides.dateRange
      : dateRange;

    setLoading(true);
    const result = await latestRequest.run(
      async () => {
        const params: NonNullable<Parameters<typeof financeService.getFinanceLogs>[0]> = {
          page: nextPage,
          pageSize: nextPageSize,
        };
        if (nextTypeFilter) params.type = nextTypeFilter;
        if (nextTargetTypeFilter) params.targetType = nextTargetTypeFilter;
        if (nextDateRange && nextDateRange[0]) params.startDate = nextDateRange[0].format('YYYY-MM-DD');
        if (nextDateRange && nextDateRange[1]) params.endDate = nextDateRange[1].format('YYYY-MM-DD');

        return financeService.getFinanceLogs(params);
      },
      (res) => {
        if (res.success && res.data) {
          setData(res.data.list);
          setTotal(res.data.total);

          const list = res.data.list;
          const stats: SummaryStats = {
            totalCount: res.data.total,
            totalReceive: list.filter(l => l.type === 'receive').reduce((sum, item) => sum + Number(item.amount), 0),
            totalPay: list.filter(l => l.type === 'pay').reduce((sum, item) => sum + Number(item.amount), 0),
            netAmount: 0
          };
          stats.netAmount = stats.totalReceive - stats.totalPay;
          setSummaryStats(stats);
        }
      },
      (error) => {
        clientLogger.error('获取财务流水失败:', error);
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [dateRange, latestRequest, page, pageSize, targetTypeFilter, typeFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 重置筛选
  const handleReset = () => {
    setTypeFilter(undefined);
    setTargetTypeFilter(undefined);
    setDateRange(null);
    setPage(1);
    fetchData({ page: 1, typeFilter: null, targetTypeFilter: null, dateRange: null });
  };

  const handleSearch = () => {
    setPage(1);
    fetchData({ page: 1 });
  };

  // 获取目标名称
  const getTargetName = (record: FinanceLog) => {
    if (record.targetType === 'customer') {
      const customer = customers[record.targetId];
      return customer?.shortName || customer?.name || `客户#${record.targetId}`;
    } else {
      const supplier = suppliers[record.targetId];
      return supplier?.shortName || supplier?.name || `供应商#${record.targetId}`;
    }
  };

  // 获取关联单据信息
  const getRefInfo = (record: FinanceLog) => {
    if (!record.refType || !record.refId) return '-';
    const refTypeMap: Record<string, string> = {
      'sales_order': '销售单',
      'purchase_order': '采购单',
      'sales_return': '销售退货',
      'purchase_return': '采购退货',
      'delivery': '送货单',
    };
    return `${refTypeMap[record.refType] || record.refType}#${record.refId}`;
  };

  // 表格列定义
  const columns: ColumnsType<FinanceLog> = [
    {
      title: '流水号',
      dataIndex: 'id',
      width: 80,
      render: (id: number) => <Text type="secondary">#{id}</Text>
    },
    {
      title: '类型',
      dataIndex: 'type',
      width: 100,
      render: (type: string) => {
        const config = typeConfig[type] || { text: type, color: 'default', icon: null };
        return (
          <Tag color={config.color} icon={config.icon}>
            {config.text}
          </Tag>
        );
      }
    },
    {
      title: '对象类型',
      dataIndex: 'targetType',
      width: 100,
      render: (targetType: string) => {
        const config = targetTypeConfig[targetType] || { text: targetType, icon: null };
        return (
          <Space>
            {config.icon}
            <Text>{config.text}</Text>
          </Space>
        );
      }
    },
    {
      title: '对象名称',
      width: 150,
      ellipsis: true,
      render: (_value: unknown, record) => (
        <Tooltip title={getTargetName(record)}>
          <Text strong>{getTargetName(record)}</Text>
        </Tooltip>
      )
    },
    {
      title: '金额',
      dataIndex: 'amount',
      width: 130,
      align: 'right' as const,
      render: (amount: number, record: FinanceLog) => {
        const value = Number(amount);
        const isIncome = record.type === 'receive';
        return (
          <Text strong style={{ color: isIncome ? '#52c41a' : '#f5222d' }}>
            {isIncome ? '+' : '-'}¥{value.toFixed(2)}
          </Text>
        );
      }
    },
    {
      title: '关联单据',
      width: 140,
      render: (_value: unknown, record) => (
        <Text type="secondary">{getRefInfo(record)}</Text>
      )
    },
    {
      title: '备注',
      dataIndex: 'remark',
      ellipsis: true,
      render: (remark: string) => remark || '-'
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm')
    },
  ];

  return (
    <div>
      {/* 统计卡片 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="info">
            <Statistic
              title={<span className="refined-summary-label">流水笔数</span>}
              value={summaryStats.totalCount}
              valueRender={value => <span className="refined-summary-value">{value}</span>}
              suffix="笔"
              prefix={<SwapOutlined className="refined-summary-icon" />}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="success">
            <Statistic
              title={<span className="refined-summary-label">收款金额</span>}
              value={summaryStats.totalReceive}
              prefix="¥"
              precision={2}
              valueStyle={{ color: '#52c41a' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="neutral">
            <Statistic
              title={<span className="refined-summary-label">付款金额</span>}
              value={summaryStats.totalPay}
              prefix="¥"
              precision={2}
              valueStyle={{ color: '#f5222d' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone={summaryStats.netAmount >= 0 ? 'success' : 'danger'}>
            <Statistic
              title={<span className="refined-summary-label">净收入</span>}
              value={summaryStats.netAmount}
              prefix="¥"
              precision={2}
              valueStyle={{ color: summaryStats.netAmount >= 0 ? '#52c41a' : '#f5222d' }}
            />
          </Card>
        </Col>
      </Row>

      {/* 筛选区域 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Row gutter={[16, 16]} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Select
                placeholder="流水类型"
                value={typeFilter}
                onChange={setTypeFilter}
                options={Object.entries(typeConfig).map(([value, { text }]) => ({ label: text, value }))}
                style={{ width: 120 }}
                allowClear
              />
              <Select
                placeholder="对象类型"
                value={targetTypeFilter}
                onChange={setTargetTypeFilter}
                options={Object.entries(targetTypeConfig).map(([value, { text }]) => ({ label: text, value }))}
                style={{ width: 120 }}
                allowClear
              />
              <RangePicker
                placeholder={['开始日期', '结束日期']}
                value={dateRange}
                onChange={(dates) => setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null)}
                presets={datePresets}
                style={{ width: 280 }}
              />
            </Space>
          </Col>
          <Col>
            <Space>
              <Button icon={<SearchOutlined />} type="primary" onClick={handleSearch}>
                搜索
              </Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>
                重置
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>

      {/* 数据表格 */}
      <Card size="small">
        <Table
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          scroll={{ x: 1100 }}
          sticky={stickyHeader}
          pagination={{
            current: page,
            total,
            pageSize,
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (total) => `共 ${total} 条`,
            onChange: (p, ps) => {
              setPage(p);
              setPageSize(ps);
                  rememberPageSize(ps);
            }
          }}
          rowClassName={(record) => {
            if (record.type === 'receive') return 'finance-log-receive';
            if (record.type === 'pay') return 'finance-log-pay';
            return '';
          }}
        />
      </Card>

      <style>{`
        .finance-log-receive {
          background-color: #f6ffed;
        }
        .finance-log-pay {
          background-color: #fff2f0;
        }
      `}</style>
    </div>
  );
};

export default FinanceLogs;
