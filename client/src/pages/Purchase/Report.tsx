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
  ShopOutlined
} from '@ant-design/icons';
import LazyEChart from '../../components/LazyEChart';
import dayjs, { type Dayjs } from 'dayjs';
import { useNavigate } from 'react-router-dom';
import {
  purchaseService,
  type PurchaseReportProductSupplierAnalysis,
  type PurchaseReportPriceTrendItem,
  type PurchaseReportQuantityTrendItem,
  type PurchaseReportStats,
  type PurchaseReportTopProduct,
  type PurchaseReportTopSupplier,
  type PurchaseReportTrendItem,
} from '../../services/purchases';
import { supplierService, type Supplier } from '../../services/suppliers';
import { productService, type Product } from '../../services/products';
import {
  REPORT_KPI_COLORS,
  REPORT_TOP_RANK_COLORS,
} from '../../constants/reportChartPalette';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { clientLogger } from '../../utils/logger';
import PurchaseProductSupplierAnalysis from './PurchaseProductSupplierAnalysis';
import { buildPurchaseReportDateAxis, buildPurchaseTrendOption, buildPurchasePriceTrendOption, buildPurchaseQuantityTrendOption, buildPurchaseProductsPieOption } from './purchaseReportCharts';

import './PurchaseWorkspace.css';

const { Text } = Typography;
const { RangePicker } = DatePicker;

type DateRange = [Dayjs, Dayjs];
type SelectOption = { label: string; value: number };
type Stats = PurchaseReportStats;
type TrendData = PurchaseReportTrendItem;
type TopProduct = PurchaseReportTopProduct;
type TopSupplier = PurchaseReportTopSupplier;
type ProductPriceTrend = PurchaseReportPriceTrendItem;
type ProductQuantityTrend = PurchaseReportQuantityTrendItem;
type ProductSupplierAnalysis = PurchaseReportProductSupplierAnalysis;

// 点击快捷项时再计算日期，工作区跨日或跨月后仍使用当前时间。
const datePresets: Array<{ label: string; value: () => DateRange }> = [
  { label: '近7天', value: () => { const now = dayjs(); return [now.subtract(7, 'day'), now]; } },
  { label: '近30天', value: () => { const now = dayjs(); return [now.subtract(30, 'day'), now]; } },
  { label: '近90天', value: () => { const now = dayjs(); return [now.subtract(90, 'day'), now]; } },
  { label: '本月', value: () => { const now = dayjs(); return [now.startOf('month'), now.endOf('month')]; } },
  { label: '上月', value: () => { const now = dayjs(); return [now.subtract(1, 'month').startOf('month'), now.subtract(1, 'month').endOf('month')]; } },
];

const PurchaseReport: React.FC = () => {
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
    paidAmount: 0
  });
  const [trendData, setTrendData] = useState<TrendData[]>([]);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [topSuppliers, setTopSuppliers] = useState<TopSupplier[]>([]);
  const [productPriceTrend, setProductPriceTrend] = useState<ProductPriceTrend[]>([]);
  const [productQuantityTrend, setProductQuantityTrend] = useState<ProductQuantityTrend[]>([]);
  const [productSupplierAnalysis, setProductSupplierAnalysis] = useState<ProductSupplierAnalysis | null>(null);
  const [selectedProductName, setSelectedProductName] = useState('');
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');

  const [supplierId, setSupplierId] = useState<number>();
  const [suppliers, setSuppliers] = useState<SelectOption[]>([]);
  const [productId, setProductId] = useState<number>();
  const [products, setProducts] = useState<SelectOption[]>([]);

  // 获取供应商列表
  useEffect(() => {
    supplierService.getAllSuppliers().then((res) => {
      if (res.success && res.data) {
        setSuppliers(res.data.map((supplier: Supplier) => ({ label: supplier.name, value: supplier.id })));
      }
    });
  }, []);

  // 获取商品列表
  useEffect(() => {
    productService.getAllProducts().then((res) => {
      if (res.success && res.data) {
        setProducts(res.data.map((product: Product) => ({ label: product.name, value: product.id })));
      }
    });
  }, []);

  // 获取报表数据
  const fetchReport = useCallback(async () => {
    const params: NonNullable<Parameters<typeof purchaseService.getPurchaseReport>[0]> = {
      startDate: dateRange[0].format('YYYY-MM-DD'),
      endDate: dateRange[1].format('YYYY-MM-DD'),
      supplierId,
      productId,
    };
    setLoading(true);
    const result = await latestRequest.run(
      () => purchaseService.getPurchaseReport(params),
      (res) => {
        if (res.success && res.data) {
          setStats(res.data.stats || {
            totalAmount: 0,
            orderCount: 0,
            avgOrderAmount: 0,
            paidAmount: 0
          });
          setTrendData(res.data.trend || []);
          setTopProducts(res.data.topProducts || []);
          setTopSuppliers(res.data.topSuppliers || []);
          setProductPriceTrend(res.data.productPriceTrend || []);
          setProductQuantityTrend(res.data.productQuantityTrend || []);
          setSelectedProductName(res.data.selectedProduct?.name || '');
          setProductSupplierAnalysis(res.data.productSupplierAnalysis || null);
        }
      },
      (error) => {
        clientLogger.error('获取采购报表失败', error);
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [dateRange, latestRequest, productId, supplierId]);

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

  // 计算付款比例
  const payRate = useMemo(() => {
    if (stats.totalAmount === 0) return 0;
    return Math.round((stats.paidAmount / stats.totalAmount) * 100);
  }, [stats]);

  // 计算待付金额
  const pendingAmount = useMemo(() => {
    return stats.totalAmount - stats.paidAmount;
  }, [stats]);

  const dateAxis = useMemo(() => buildPurchaseReportDateAxis(dateRange), [dateRange]);

  const currentProductName = useMemo(() => {
    const matched = products.find(item => item.value === productId);
    return matched?.label || selectedProductName || '当前商品';
  }, [products, productId, selectedProductName]);

  const productTrendTitleSuffix = useMemo(() => {
    if (!selectedProductName) return '';
    if (productId) return `（${currentProductName}）`;
    return `（默认TOP1：${currentProductName}）`;
  }, [selectedProductName, productId, currentProductName]);

  const trendOption = useMemo(() => buildPurchaseTrendOption(trendData, chartType, dateAxis), [trendData, chartType, dateAxis]);
  const productPriceTrendOption = useMemo(() => buildPurchasePriceTrendOption(productPriceTrend, dateAxis), [productPriceTrend, dateAxis]);
  const productQuantityTrendOption = useMemo(() => buildPurchaseQuantityTrendOption(productQuantityTrend, dateAxis), [productQuantityTrend, dateAxis]);
  const topProductsPieOption = useMemo(() => buildPurchaseProductsPieOption(topProducts), [topProducts]);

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
          borderRadius: '50%',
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
      title: '采购数量',
      dataIndex: 'total_qty',
      width: 100,
      align: 'right' as const,
      render: (v: number) => <Text strong>{v}</Text>
    },
    {
      title: '采购金额',
      dataIndex: 'total_amount',
      width: 120,
      align: 'right' as const,
      render: (v: number) => <Text strong style={{ color: REPORT_KPI_COLORS.warning }}>¥{Number(v).toLocaleString()}</Text>
    },
    {
      title: '占比',
      width: 80,
      align: 'right' as const,
      render: (_value: unknown, record: TopProduct) => {
        const totalPurchase = topProducts.reduce((sum, p) => sum + Number(p.total_amount), 0);
        const percent = totalPurchase > 0 ? (Number(record.total_amount) / totalPurchase * 100).toFixed(1) : '0';
        return <Text type="secondary">{percent}%</Text>;
      }
    }
  ];

  // 供应商排行表格列
  const supplierColumns: ColumnsType<TopSupplier> = [
    {
      title: '排名',
      key: 'rank',
      width: 60,
      align: 'center' as const,
      render: (_value: unknown, _record: TopSupplier, i: number) => (
        <span style={{
          display: 'inline-block',
          width: 24,
          height: 24,
          lineHeight: '24px',
          textAlign: 'center',
          borderRadius: '50%',
          background: i < 3 ? REPORT_TOP_RANK_COLORS[i] : 'var(--management-border-soft, rgba(15, 23, 42, 0.05))',
          color: i < 3 ? '#fff' : '#666',
          fontWeight: 'bold'
        }}>
          {i + 1}
        </span>
      )
    },
    {
      title: '供应商名称',
      dataIndex: 'name',
      ellipsis: true
    },
    {
      title: '订单数',
      dataIndex: 'order_count',
      width: 80,
      align: 'center' as const,
      render: (v: number) => <Text>{v}单</Text>
    },
    {
      title: '采购金额',
      dataIndex: 'total_amount',
      width: 120,
      align: 'right' as const,
      render: (v: number) => <Text strong style={{ color: REPORT_KPI_COLORS.warning }}>¥{Number(v).toLocaleString()}</Text>
    }
  ];

  return (
    <Card
      className="purchase-report-page"
      title={
        <Space>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/purchase')}>返回</Button>
          <BarChartOutlined />
          <h1>采购报表</h1>
        </Space>
      }
      bordered={false}
      extra={
        <Space wrap className="purchase-report-filters">
          <Button size="small" onClick={() => handleQuickRange(7)}>近7天</Button>
          <Button size="small" onClick={() => handleQuickRange(30)}>近30天</Button>
          <Button size="small" onClick={() => handleQuickRange(90)}>近90天</Button>
          <Select
            placeholder="选择供应商"
            value={supplierId}
            onChange={setSupplierId}
            options={suppliers}
            style={{ width: 150 }}
            allowClear
            showSearch
            optionFilterProp="label"
          />
          <Select
            placeholder="选择商品"
            value={productId}
            onChange={setProductId}
            options={products}
            style={{ width: 170 }}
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
        <Row gutter={0} className="purchase-report-summary" style={{ marginBottom: 24 }}>
          <Col xs={24} sm={12} xl={6}>
            <Card className="refined-summary-stat" data-summary-tone="info">
              <Statistic
                title={
                  <Space className="refined-summary-label">
                    <DollarOutlined className="refined-summary-icon" style={{ color: REPORT_KPI_COLORS.warning }} />
                    <span>采购总额</span>
                  </Space>
                }
                value={stats.totalAmount}
                prefix="¥"
                precision={2}
                valueStyle={{ color: REPORT_KPI_COLORS.warning, fontSize: 'calc(25px * var(--app-font-scale, 1))' }}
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
                valueStyle={{ color: REPORT_KPI_COLORS.primary, fontSize: 'calc(25px * var(--app-font-scale, 1))' }}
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
                valueStyle={{ color: REPORT_KPI_COLORS.accent, fontSize: 'calc(25px * var(--app-font-scale, 1))' }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <Card className="refined-summary-stat" data-summary-tone="success">
              <Statistic
                title={
                  <Space className="refined-summary-label">
                    <DollarOutlined className="refined-summary-icon" style={{ color: REPORT_KPI_COLORS.success }} />
                    <span>已付款金额</span>
                    <Tooltip title={`付款率 ${payRate}%`}>
                      <Text type="secondary" className="refined-summary-note" style={{ fontSize: 'calc(12px * var(--app-font-scale, 1))' }}>({payRate}%)</Text>
                    </Tooltip>
                  </Space>
                }
                value={stats.paidAmount}
                prefix="¥"
                precision={2}
                valueStyle={{ color: REPORT_KPI_COLORS.success, fontSize: 'calc(25px * var(--app-font-scale, 1))' }}
              />
              {pendingAmount > 0 && (
                <div style={{ marginTop: 8 }}>
                  <Text type="secondary">待付: </Text>
                  <Text type="danger">¥{pendingAmount.toLocaleString()}</Text>
                </div>
              )}
            </Card>
          </Col>
        </Row>

        {/* 采购趋势图 */}
        <Card
          title="按供应商采购趋势"
          style={{ marginBottom: 24 }}
          extra={
            <Segmented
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
            <LazyEChart option={trendOption} style={{ height: 400 }} notMerge={true} />
          ) : (
            <Empty description="暂无数据" style={{ padding: 100 }} />
          )}
        </Card>

        {/* 商品趋势图 */}
        <Row gutter={[24, 24]} style={{ marginBottom: 24 }}>
          <Col xs={24} xl={12}>
            <Card title={`商品采购单价趋势${productTrendTitleSuffix}`}>
              {selectedProductName ? (
                productPriceTrend.length > 0 ? (
                  <LazyEChart option={productPriceTrendOption} style={{ height: 320 }} notMerge={true} />
                ) : (
                  <Empty description="当前筛选下暂无商品单价趋势数据" style={{ padding: 60 }} />
                )
              ) : (
                <Empty description="当前筛选下暂无可分析商品" style={{ padding: 60 }} />
              )}
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card title={`商品采购数量趋势${productTrendTitleSuffix}`}>
              {selectedProductName ? (
                productQuantityTrend.length > 0 ? (
                  <LazyEChart option={productQuantityTrendOption} style={{ height: 320 }} notMerge={true} />
                ) : (
                  <Empty description="当前筛选下暂无商品数量趋势数据" style={{ padding: 60 }} />
                )
              ) : (
                <Empty description="当前筛选下暂无可分析商品" style={{ padding: 60 }} />
              )}
            </Card>
          </Col>
        </Row>

        <div className="purchase-report-supplier-analysis">
          <PurchaseProductSupplierAnalysis productSupplierAnalysis={productSupplierAnalysis} />
        </div>

        {/* 排行榜 */}
        <Row gutter={[24, 24]}>
          <Col xs={24} xl={12}>
            <Card title={<Space><ShoppingOutlined /> 采购商品TOP10</Space>}>
              {topProducts.length > 0 ? (
                <Table
                  columns={productColumns}
                  dataSource={topProducts.slice(0, 10)}
                  rowKey="name"
                  pagination={false}
                  size="middle"
                  scroll={{ x: 520 }}
                />
              ) : (
                <Empty description="暂无数据" />
              )}
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card title={<Space><ShopOutlined /> 供应商排行TOP10</Space>}>
              {topSuppliers.length > 0 ? (
                <Table
                  columns={supplierColumns}
                  dataSource={topSuppliers.slice(0, 10)}
                  rowKey="name"
                  pagination={false}
                  size="middle"
                  scroll={{ x: 520 }}
                />
              ) : (
                <Empty description="暂无数据" />
              )}
            </Card>
          </Col>
        </Row>

        {/* 采购额占比 */}
        <Card title="采购额占比" style={{ marginTop: 24 }}>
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

export default PurchaseReport;
