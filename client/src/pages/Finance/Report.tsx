import React, { useState, useEffect, useCallback } from 'react';
import { Card, Row, Col, Spin, message, Typography, Button, Table, Progress } from 'antd';
import {
  ArrowUpOutlined,
  ArrowDownOutlined,
  WalletOutlined,
  ShoppingCartOutlined,
  DollarOutlined,
  BankOutlined,
} from '@ant-design/icons';
import { financeService } from '../../services/finances';
import dayjs, { Dayjs } from 'dayjs';
import { REPORT_KPI_COLORS, REPORT_KPI_SURFACE_COLORS } from '../../constants/reportChartPalette';

const { Title, Text } = Typography;

interface FinanceSummary {
  totalReceivable: number;
  totalPayable: number;
  netAssets: number;
  totalSales: number;
  totalReceived: number;
  salesReceivable: number;
  totalPurchase: number;
  totalPaid: number;
  purchasePayable: number;
  periodSales: number;
  periodPurchase: number;
  periodReceived: number;
  periodPaid: number;
  periodGrossProfit: number;
  periodNetCashFlow: number;
  totalGrossProfit: number;
  netCashFlow: number;
  receiveRate: number;
  payRate: number;
  grossProfitRate: number;
}

// 格式化金额
const formatMoney = (value: number): string => {
  return '¥' + value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

type TimeRange = 'today' | 'month' | 'year';

const getDateRange = (type: TimeRange): [Dayjs, Dayjs] => {
  switch (type) {
    case 'today':
      return [dayjs().startOf('day'), dayjs().endOf('day')];
    case 'month':
      return [dayjs().startOf('month'), dayjs().endOf('month')];
    case 'year':
      return [dayjs().startOf('year'), dayjs().endOf('year')];
  }
};

const getTimeLabel = (type: TimeRange): string => {
  switch (type) {
    case 'today': return '今日';
    case 'month': return '本月';
    case 'year': return '今年';
  }
};

// 主组件
const FinanceReport: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<FinanceSummary>({
    totalReceivable: 0, totalPayable: 0, netAssets: 0,
    totalSales: 0, totalReceived: 0, salesReceivable: 0,
    totalPurchase: 0, totalPaid: 0, purchasePayable: 0,
    periodSales: 0, periodPurchase: 0, periodReceived: 0, periodPaid: 0,
    periodGrossProfit: 0, periodNetCashFlow: 0,
    totalGrossProfit: 0, netCashFlow: 0,
    receiveRate: 0, payRate: 0, grossProfitRate: 0
  });
  const [timeRange, setTimeRange] = useState<TimeRange>('month');

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    try {
      const [startDate, endDate] = getDateRange(timeRange);
      const res = await financeService.getReportSummary({
        startDate: startDate.format('YYYY-MM-DD'),
        endDate: endDate.format('YYYY-MM-DD')
      });
      const responseData = res as unknown as { success: boolean; data: FinanceSummary };
      if (responseData.success) {
        setSummary(responseData.data);
      }
    } catch {
      message.error('获取数据失败');
    } finally {
      setLoading(false);
    }
  }, [timeRange]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const timeLabel = getTimeLabel(timeRange);

  // 销售数据
  const salesData = [
    { key: '1', item: '销售总额', amount: summary.totalSales },
    { key: '2', item: '已收款', amount: summary.totalReceived },
    { key: '3', item: '待收款（应收）', amount: summary.salesReceivable },
  ];

  // 采购数据
  const purchaseData = [
    { key: '1', item: '采购总额', amount: summary.totalPurchase },
    { key: '2', item: '已付款', amount: summary.totalPaid },
    { key: '3', item: '待付款（应付）', amount: summary.purchasePayable },
  ];

  const columns = [
    { title: '项目', dataIndex: 'item', key: 'item' },
    {
      title: '金额',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right' as const,
      render: (val: number) => <span style={{ fontWeight: 600 }}>{formatMoney(val)}</span>
    },
  ];

  return (
    <div
      style={{
        padding: 24,
        background: 'var(--management-page-bg, #f5f7fa)',
        minHeight: '100vh',
      }}
    >
      {/* 标题和时间选择 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <Title level={4} style={{ margin: 0 }}>财务报表</Title>
        <div style={{ background: 'var(--management-surface-bg, #fff)', padding: 4, borderRadius: 8 }}>
          {(['today', 'month', 'year'] as TimeRange[]).map(t => (
            <Button
              key={t}
              type={timeRange === t ? 'primary' : 'text'}
              onClick={() => setTimeRange(t)}
              style={{ borderRadius: 6 }}
            >
              {getTimeLabel(t)}
            </Button>
          ))}
        </div>
      </div>

      <Spin spinning={loading}>
        {/* 第一行：核心指标 */}
        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col span={6}>
            <Card className="refined-summary-stat" data-summary-tone="info" bodyStyle={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                <DollarOutlined className="refined-summary-icon" style={{ fontSize: 20, color: REPORT_KPI_COLORS.primary, marginRight: 8 }} />
                <Text className="refined-summary-label" type="secondary">{timeLabel}销售</Text>
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, color: REPORT_KPI_COLORS.primary }}>
                {formatMoney(summary.periodSales)}
              </div>
            </Card>
          </Col>
          <Col span={6}>
            <Card className="refined-summary-stat" data-summary-tone="info" bodyStyle={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                <ShoppingCartOutlined className="refined-summary-icon" style={{ fontSize: 20, color: REPORT_KPI_COLORS.accent, marginRight: 8 }} />
                <Text className="refined-summary-label" type="secondary">{timeLabel}采购</Text>
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, color: REPORT_KPI_COLORS.accent }}>
                {formatMoney(summary.periodPurchase)}
              </div>
            </Card>
          </Col>
          <Col span={6}>
            <Card className="refined-summary-stat" data-summary-tone={summary.periodGrossProfit >= 0 ? 'success' : 'danger'} bodyStyle={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                <WalletOutlined className="refined-summary-icon" style={{ fontSize: 20, color: REPORT_KPI_COLORS.success, marginRight: 8 }} />
                <Text className="refined-summary-label" type="secondary">{timeLabel}毛利</Text>
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, color: summary.periodGrossProfit >= 0 ? REPORT_KPI_COLORS.success : REPORT_KPI_COLORS.danger }}>
                {formatMoney(summary.periodGrossProfit)}
              </div>
            </Card>
          </Col>
          <Col span={6}>
            <Card className="refined-summary-stat" data-summary-tone={summary.periodNetCashFlow >= 0 ? 'success' : 'danger'} bodyStyle={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                <BankOutlined className="refined-summary-icon" style={{ fontSize: 20, color: REPORT_KPI_COLORS.warning, marginRight: 8 }} />
                <Text className="refined-summary-label" type="secondary">{timeLabel}净现金流</Text>
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, color: summary.periodNetCashFlow >= 0 ? REPORT_KPI_COLORS.success : REPORT_KPI_COLORS.danger }}>
                {summary.periodNetCashFlow >= 0 ? '+' : ''}{formatMoney(summary.periodNetCashFlow)}
              </div>
              <Text className="refined-summary-note" type="secondary" style={{ fontSize: 12 }}>收款 - 付款</Text>
            </Card>
          </Col>
        </Row>

        {/* 第二行：资金流向 */}
        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: 20 }}>
          <Title level={5} style={{ marginBottom: 16 }}>{timeLabel}资金流向</Title>
          <Row gutter={48}>
            <Col span={8}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                <ArrowUpOutlined style={{ color: REPORT_KPI_COLORS.success, marginRight: 8 }} />
                <Text>收款</Text>
              </div>
              <div style={{ fontSize: 28, fontWeight: 700, color: REPORT_KPI_COLORS.success }}>
                {formatMoney(summary.periodReceived)}
              </div>
            </Col>
            <Col span={8}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                <ArrowDownOutlined style={{ color: REPORT_KPI_COLORS.danger, marginRight: 8 }} />
                <Text>付款</Text>
              </div>
              <div style={{ fontSize: 28, fontWeight: 700, color: REPORT_KPI_COLORS.danger }}>
                {formatMoney(summary.periodPaid)}
              </div>
            </Col>
            <Col span={8}>
              <div style={{ marginBottom: 8 }}>
                <Text>净流入</Text>
              </div>
              <div style={{ fontSize: 28, fontWeight: 700, color: summary.periodNetCashFlow >= 0 ? REPORT_KPI_COLORS.success : REPORT_KPI_COLORS.danger }}>
                {summary.periodNetCashFlow >= 0 ? '+' : ''}{formatMoney(summary.periodNetCashFlow)}
              </div>
            </Col>
          </Row>
        </Card>

        {/* 第三行：销售和采购明细 */}
        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col span={12}>
            <Card title="销售汇总（累计）" bodyStyle={{ padding: 0 }}>
              <Table
                dataSource={salesData}
                columns={columns}
                pagination={false}
                size="middle"
              />
              <div style={{ padding: 16, borderTop: '1px solid var(--management-border-soft, rgba(15, 23, 42, 0.05))' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text>收款进度</Text>
                  <Text strong>{summary.receiveRate.toFixed(1)}%</Text>
                </div>
                <Progress
                  percent={Math.min(summary.receiveRate, 100)}
                  showInfo={false}
                  strokeColor={REPORT_KPI_COLORS.success}
                  style={{ marginTop: 8 }}
                />
              </div>
            </Card>
          </Col>
          <Col span={12}>
            <Card title="采购汇总（累计）" bodyStyle={{ padding: 0 }}>
              <Table
                dataSource={purchaseData}
                columns={columns}
                pagination={false}
                size="middle"
              />
              <div style={{ padding: 16, borderTop: '1px solid var(--management-border-soft, rgba(15, 23, 42, 0.05))' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text>付款进度</Text>
                  <Text strong>{summary.payRate.toFixed(1)}%</Text>
                </div>
                <Progress
                  percent={Math.min(summary.payRate, 100)}
                  showInfo={false}
                  strokeColor={REPORT_KPI_COLORS.accent}
                  style={{ marginTop: 8 }}
                />
              </div>
            </Card>
          </Col>
        </Row>

        {/* 第四行：应收应付汇总 */}
        <Card title="应收应付汇总">
          <Row gutter={48}>
            <Col span={8}>
              <div style={{ textAlign: 'center', padding: '20px 0' }}>
                <Text type="secondary">应收账款（客户欠我）</Text>
                <div style={{ fontSize: 32, fontWeight: 700, color: REPORT_KPI_COLORS.warning, marginTop: 8 }}>
                  {formatMoney(summary.totalReceivable)}
                </div>
              </div>
            </Col>
            <Col span={8}>
              <div style={{ textAlign: 'center', padding: '20px 0' }}>
                <Text type="secondary">应付账款（我欠供应商）</Text>
                <div style={{ fontSize: 32, fontWeight: 700, color: REPORT_KPI_COLORS.danger, marginTop: 8 }}>
                  {formatMoney(summary.totalPayable)}
                </div>
              </div>
            </Col>
            <Col span={8}>
              <div style={{ textAlign: 'center', padding: '20px 0', background: summary.netAssets >= 0 ? REPORT_KPI_SURFACE_COLORS.success : REPORT_KPI_SURFACE_COLORS.danger, borderRadius: 8 }}>
                <Text type="secondary">净资产（应收 - 应付）</Text>
                <div style={{ fontSize: 32, fontWeight: 700, color: summary.netAssets >= 0 ? REPORT_KPI_COLORS.success : REPORT_KPI_COLORS.danger, marginTop: 8 }}>
                  {summary.netAssets >= 0 ? '+' : ''}{formatMoney(summary.netAssets)}
                </div>
              </div>
            </Col>
          </Row>
        </Card>
      </Spin>
    </div>
  );
};

export default FinanceReport;
