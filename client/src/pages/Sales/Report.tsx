import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { Card, Row, Col, Statistic, DatePicker, Table, Space, Button, Typography, Spin, Empty, Segmented, Tooltip, Select } from 'antd';
import type { RangePickerProps } from 'antd/es/date-picker';
import type { ColumnsType } from 'antd/es/table';
import {
  BarChartOutlined,
  ShoppingOutlined,
  DollarOutlined,
  FileTextOutlined,
  ReloadOutlined,
  ArrowLeftOutlined,
  LineChartOutlined,
  UserOutlined
} from '@ant-design/icons';
import LazyEChart from '../../components/LazyEChart';
import dayjs, { type Dayjs } from 'dayjs';
import { useNavigate } from 'react-router-dom';
import {
  salesService,
  type SalesReportStats as Stats,
  type SalesReportTopCustomer as TopCustomer,
  type SalesReportTopProduct as TopProduct,
  type SalesReportTrendItem as TrendData,
} from '../../services/sales';
import { customerService, type Customer } from '../../services/customers';
import {
  REPORT_CHART_SERIES_COLORS,
  REPORT_KPI_COLORS,
  REPORT_TOP_RANK_COLORS,
} from '../../constants/reportChartPalette';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { clientLogger } from '../../utils/logger';
import './SalesWorkspace.css';

const { Text } = Typography;
const { RangePicker } = DatePicker;

type DateRange = [Dayjs, Dayjs];
type CustomerOption = { label: string; value: number };

// 点击快捷项时再计算日期，工作区跨日或跨月后仍使用当前时间。
const datePresets: Array<{ label: string; value: () => DateRange }> = [
  { label: '近7天', value: () => { const now = dayjs(); return [now.subtract(7, 'day'), now]; } },
  { label: '近30天', value: () => { const now = dayjs(); return [now.subtract(30, 'day'), now]; } },
  { label: '近90天', value: () => { const now = dayjs(); return [now.subtract(90, 'day'), now]; } },
  { label: '本月', value: () => { const now = dayjs(); return [now.startOf('month'), now.endOf('month')]; } },
  { label: '上月', value: () => { const now = dayjs(); return [now.subtract(1, 'month').startOf('month'), now.subtract(1, 'month').endOf('month')]; } },
];

const SalesReport: React.FC = () => {
  const navigate = useNavigate();
  const latestRequest = useLatestRequest();
  const [loading, setLoading] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange>([
    dayjs().subtract(30, 'day'),
    dayjs()
  ]);
  const [stats, setStats] = useState<Stats>({
    totalAmount: 0,
    orderCount: 0,
    avgOrderAmount: 0,
    receivedAmount: 0
  });
  const [trendData, setTrendData] = useState<TrendData[]>([]);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [topCustomers, setTopCustomers] = useState<TopCustomer[]>([]);
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');

  const [customerId, setCustomerId] = useState<number>();
  const [customers, setCustomers] = useState<CustomerOption[]>([]);

  // 获取客户列表
  useEffect(() => {
    customerService.getAllCustomers().then((res) => {
      if (res.success && res.data) {
        setCustomers(res.data.map((customer: Customer) => ({ label: customer.shortName || customer.name, value: customer.id })));
      }
    });
  }, []);

  // 获取报表数据
  const fetchReport = useCallback(async () => {
    const params: NonNullable<Parameters<typeof salesService.getSalesReport>[0]> = {
      startDate: dateRange[0].format('YYYY-MM-DD'),
      endDate: dateRange[1].format('YYYY-MM-DD'),
      customerId,
    };
    setLoading(true);
    const result = await latestRequest.run(
      () => salesService.getSalesReport(params),
      (res) => {
        if (res.success && res.data) {
          setStats(res.data.stats || {
            totalAmount: 0,
            orderCount: 0,
            avgOrderAmount: 0,
            receivedAmount: 0
          });
          setTrendData(res.data.trend || []);
          setTopProducts(res.data.topProducts || []);
          setTopCustomers(res.data.topCustomers || []);
        }
      },
      (_error) => {
        clientLogger.error('获取销售报表失败', _error);
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [customerId, dateRange, latestRequest]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  // 日期变化处理
  const handleDateChange: NonNullable<RangePickerProps['onChange']> = (dates) => {
    if (dates && dates[0] && dates[1]) {
      setDateRange([dates[0], dates[1]]);
    }
  };

  // 快捷范围选择
  const handleQuickRange = (days: number) => {
    setDateRange([dayjs().subtract(days, 'day'), dayjs()]);
  };

  // 计算收款比例
  const receiveRate = useMemo(() => {
    if (stats.totalAmount === 0) return 0;
    return Math.round((stats.receivedAmount / stats.totalAmount) * 100);
  }, [stats]);

  // 计算待收金额
  const pendingAmount = useMemo(() => {
    return stats.totalAmount - stats.receivedAmount;
  }, [stats]);

  // 销售趋势图配置 - 按客户分组显示（参考采购报表）
  const trendOption = useMemo(() => {
    // Generate all dates in the range
    const dates: string[] = [];
    const start = dateRange[0];
    const end = dateRange[1];
    const diff = end.diff(start, 'day');

    for (let i = 0; i <= diff; i++) {
      dates.push(start.add(i, 'day').format('YYYY-MM-DD'));
    }

    const customerNames = Array.from(new Set(trendData.map(item => item.customerName)));

    // Prepare series data
    const series = customerNames.map(customerName => {
      return {
        name: customerName,
        type: chartType,
        stack: 'total', // Enable stacking
        emphasis: { focus: 'series' },
        data: dates.map(date => {
          const item = trendData.find(d => d.date === date && d.customerName === customerName);
          return item ? item.amount : 0;
        }),
        itemStyle: { borderRadius: [0, 0, 0, 0] } // Stacked bars usually don't have radius
      };
    });

    return {
      color: REPORT_CHART_SERIES_COLORS,
      title: {
        text: '销售趋势',
        left: 'center',
        textStyle: { fontSize: 16 }
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' }
      },
      legend: {
        data: customerNames,
        top: 30,
        type: 'scroll'
      },
      xAxis: {
        type: 'category',
        data: dates.map(date => date.substring(5)), // Only show MM-DD
        axisLabel: {
          rotate: dates.length > 15 ? 45 : 0,
        },
        axisTick: { alignWithLabel: true }
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          formatter: (value: number) => value >= 10000 ? `${(value / 10000).toFixed(1)}万` : value.toString()
        },
        splitLine: { lineStyle: { type: 'dashed' } }
      },
      series: series.length > 0 ? series : [{ type: chartType, data: [] }], // Handle empty data
      grid: { left: 60, right: 20, bottom: dates.length > 15 ? 80 : 40, top: 80 },
      dataZoom: dates.length > 30 ? [
        { type: 'inside', start: 0, end: 100 },
        { type: 'slider', start: 0, end: 100, height: 20, bottom: 10 }
      ] : undefined
    };
  }, [trendData, chartType, dateRange]);

  // 热销商品饼图配置
  const topProductsPieOption = useMemo(() => ({
    color: REPORT_CHART_SERIES_COLORS,
    title: {
      text: '销售额占比',
      left: 'center',
      textStyle: { fontSize: 14 }
    },
    tooltip: {
      trigger: 'item',
      formatter: '{b}: ¥{c} ({d}%)'
    },
    legend: {
      type: 'scroll',
      orient: 'vertical',
      right: 10,
      top: 20,
      bottom: 20
    },
    series: [{
      type: 'pie',
      radius: ['40%', '70%'],
      center: ['40%', '50%'],
      avoidLabelOverlap: false,
      itemStyle: {
        borderRadius: 4,
        borderColor: '#fff',
        borderWidth: 2
      },
      label: { show: false },
      emphasis: {
        label: { show: true, fontSize: 14, fontWeight: 'bold' }
      },
      labelLine: { show: false },
      data: topProducts.slice(0, 10).map((p) => ({
        name: p.name,
        value: Number(p.total_amount).toFixed(2),
      }))
    }]
  }), [topProducts]);

  // 商品排行表格列
  const productColumns: ColumnsType<TopProduct> = [
    {
      title: '排名',
      key: 'rank',
      width: 60,
      align: 'center' as const,
      render: (_value: unknown, _record: TopProduct, i: number) => (
        <span style={{
          display: 'inline-block',
          width: 24,
          height: 24,
          lineHeight: '24px',
          textAlign: 'center',
          borderRadius: 5,
          background: i < 3 ? REPORT_TOP_RANK_COLORS[i] : 'var(--management-border-soft, rgba(15, 23, 42, 0.05))',
          color: i < 3 ? '#fff' : '#666',
          fontWeight: 'bold'
        }}>
          {i + 1}
        </span>
      )
    },
    {
      title: '商品名称',
      dataIndex: 'name',
      ellipsis: true
    },
    {
      title: '销售数量',
      dataIndex: 'total_qty',
      width: 100,
      align: 'right' as const,
      render: (v: number) => <Text strong>{v}</Text>
    },
    {
      title: '销售金额',
      dataIndex: 'total_amount',
      width: 120,
      align: 'right' as const,
      render: (v: number) => <Text strong style={{ color: REPORT_KPI_COLORS.primary }}>¥{Number(v).toLocaleString()}</Text>
    },
    {
      title: '占比',
      width: 80,
      align: 'right' as const,
      render: (_value: unknown, record: TopProduct) => {
        const totalSales = topProducts.reduce((sum, p) => sum + Number(p.total_amount), 0);
        const percent = totalSales > 0 ? (Number(record.total_amount) / totalSales * 100).toFixed(1) : '0';
        return <Text type="secondary">{percent}%</Text>;
      }
    }
  ];

  // 客户排行表格列
  const customerColumns: ColumnsType<TopCustomer> = [
    {
      title: '排名',
      key: 'rank',
      width: 60,
      align: 'center' as const,
      render: (_value: unknown, _record: TopCustomer, i: number) => (
        <span style={{
          display: 'inline-block',
          width: 24,
          height: 24,
          lineHeight: '24px',
          textAlign: 'center',
          borderRadius: 5,
          background: i < 3 ? REPORT_TOP_RANK_COLORS[i] : 'var(--management-border-soft, rgba(15, 23, 42, 0.05))',
          color: i < 3 ? '#fff' : '#666',
          fontWeight: 'bold'
        }}>
          {i + 1}
        </span>
      )
    },
    {
      title: '客户名称',
      dataIndex: 'name',
      ellipsis: true,
      render: (_: string, record: TopCustomer) => {
        const displayName = record.short_name || record.name;
        if (record.short_name && record.short_name !== record.name) {
          return <Tooltip title={record.name}><span>{displayName}</span></Tooltip>;
        }
        return displayName;
      }
    },
    {
      title: '订单数',
      dataIndex: 'order_count',
      width: 80,
      align: 'center' as const,
      render: (v: number) => <Text>{v}单</Text>
    },
    {
      title: '销售金额',
      dataIndex: 'total_amount',
      width: 120,
      align: 'right' as const,
      render: (v: number) => <Text strong style={{ color: REPORT_KPI_COLORS.primary }}>¥{Number(v).toLocaleString()}</Text>
    }
  ];

  return (
    <Card
      className="sales-report-page"
      title={
        <Space className="sales-secondary-heading" wrap>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/sales')}>返回</Button>
          <h1>销售报表</h1>
        </Space>
      }
      bordered={false}
      extra={
        <Space className="sales-report-filters" wrap>
          <Button size="small" onClick={() => handleQuickRange(7)}>近7天</Button>
          <Button size="small" onClick={() => handleQuickRange(30)}>近30天</Button>
          <Button size="small" onClick={() => handleQuickRange(90)}>近90天</Button>
          <Select
            aria-label="按客户筛选销售报表"
            placeholder="选择客户"
            value={customerId}
            onChange={setCustomerId}
            options={customers}
            style={{ width: 150 }}
            allowClear
            showSearch
            optionFilterProp="label"
          />
          <RangePicker
            value={dateRange}
            onChange={handleDateChange}
            allowClear={false}
            presets={datePresets}
          />
          <Button icon={<ReloadOutlined />} onClick={fetchReport} loading={loading}>
            刷新
          </Button>
        </Space>
      }
    >
      <Spin spinning={loading}>
        {/* 统计卡片 */}
        <Row gutter={0} className="sales-report-summary">
          <Col xs={24} sm={12} xl={6}>
            <Card className="refined-summary-stat" data-summary-tone="success">
              <Statistic
                title={
                  <Space className="refined-summary-label">
                    <DollarOutlined className="refined-summary-icon" style={{ color: REPORT_KPI_COLORS.success }} />
                    <span>销售总额</span>
                  </Space>
                }
                value={stats.totalAmount}
                prefix="¥"
                precision={2}
                valueStyle={{ color: REPORT_KPI_COLORS.success, fontSize: 28 }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <Card className="refined-summary-stat" data-summary-tone="info">
              <Statistic
                title={
                  <Space className="refined-summary-label">
                    <FileTextOutlined className="refined-summary-icon" style={{ color: REPORT_KPI_COLORS.primary }} />
                    <span>订单数量</span>
                  </Space>
                }
                value={stats.orderCount}
                suffix="单"
                valueStyle={{ color: REPORT_KPI_COLORS.primary, fontSize: 28 }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <Card className="refined-summary-stat" data-summary-tone="neutral">
              <Statistic
                title={
                  <Space className="refined-summary-label">
                    <ShoppingOutlined className="refined-summary-icon" style={{ color: REPORT_KPI_COLORS.accent }} />
                    <span>平均订单金额</span>
                  </Space>
                }
                value={stats.avgOrderAmount}
                prefix="¥"
                precision={2}
                valueStyle={{ color: REPORT_KPI_COLORS.accent, fontSize: 28 }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <Card className="refined-summary-stat" data-summary-tone="success">
              <Statistic
                title={
                  <Space className="refined-summary-label">
                    <DollarOutlined className="refined-summary-icon" style={{ color: REPORT_KPI_COLORS.success }} />
                    <span>已收款金额</span>
                    <Tooltip title={`收款率 ${receiveRate}%`}>
                      <Text type="secondary" className="sales-report-receive-rate refined-summary-note">({receiveRate}%)</Text>
                    </Tooltip>
                  </Space>
                }
                value={stats.receivedAmount}
                prefix="¥"
                precision={2}
                valueStyle={{ color: REPORT_KPI_COLORS.success, fontSize: 28 }}
              />
              {pendingAmount > 0 && (
                <div style={{ marginTop: 8 }}>
                  <Text type="secondary">待收: </Text>
                  <Text type="danger">¥{pendingAmount.toLocaleString()}</Text>
                </div>
              )}
            </Card>
          </Col>
        </Row>

        {/* 销售趋势图 */}
        <Card
          title="销售趋势"
          style={{ marginBottom: 24 }}
          extra={
            <Segmented
              aria-label="销售趋势图类型"
              options={[
                { label: <><BarChartOutlined /> 柱状图</>, value: 'bar' },
                { label: <><LineChartOutlined /> 折线图</>, value: 'line' }
              ]}
              value={chartType}
              onChange={(v) => setChartType(v as 'bar' | 'line')}
            />
          }
        >
          {trendData.length > 0 ? (
            <LazyEChart option={trendOption} style={{ height: 400 }} />
          ) : (
            <Empty description="暂无数据" style={{ padding: 100 }} />
          )}
        </Card>

        {/* 排行榜 */}
        <Row gutter={[24, 24]} className="sales-report-rankings">
          <Col xs={24} xl={12}>
            <Card title={<Space><ShoppingOutlined /> 热销商品TOP10</Space>}>
              {topProducts.length > 0 ? (
                <Table
                  columns={productColumns}
                  dataSource={topProducts.slice(0, 10)}
                  rowKey="name"
                  pagination={false}
                  size="middle"
                  scroll={{ x: 'max-content' }}
                />
              ) : (
                <Empty description="暂无数据" />
              )}
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card title={<Space><UserOutlined /> 客户排行TOP10</Space>}>
              {topCustomers.length > 0 ? (
                <Table
                  columns={customerColumns}
                  dataSource={topCustomers.slice(0, 10)}
                  rowKey="name"
                  pagination={false}
                  size="middle"
                  scroll={{ x: 'max-content' }}
                />
              ) : (
                <Empty description="暂无数据" />
              )}
            </Card>
          </Col>
        </Row>

        {/* 销售额占比 */}
        <Card title="销售额占比" style={{ marginTop: 24 }}>
          {topProducts.length > 0 ? (
            <LazyEChart option={topProductsPieOption} style={{ height: 360 }} />
          ) : (
            <Empty description="暂无数据" style={{ padding: 80 }} />
          )}
        </Card>
      </Spin>
    </Card>
  );
};

export default SalesReport;
