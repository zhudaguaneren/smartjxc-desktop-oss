import React, { useEffect, useState, useCallback } from 'react';
import { Table, Button, Space, Card, Tag, Input, Select, Row, Col, Typography, Statistic, message, DatePicker, Modal, Descriptions } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import {
  SearchOutlined,
  ReloadOutlined,
  ExportOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  SwapOutlined,
  FileTextOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { stockService, type StockLog } from '../../services/stocks';
import { categoryService, type Category } from '../../services/categories';
import { productService, type Product } from '../../services/products';
import { clientLogger } from '../../utils/logger';
import { buildStockLogParams } from './stockQueryParams';

const { Text } = Typography;
const { RangePicker } = DatePicker;

// 流水类型配置
const typeConfig: Record<string, { text: string; color: string; icon: React.ReactNode }> = {
  purchase_in: { text: '采购入库', color: 'success', icon: <ArrowUpOutlined /> },
  purchase_return: { text: '采购退货', color: 'orange', icon: <ArrowDownOutlined /> },
  sales_out: { text: '销售出库', color: 'error', icon: <ArrowDownOutlined /> },
  sales_return: { text: '销售退货', color: 'warning', icon: <ArrowUpOutlined /> },
  advance_delivery_out: { text: '先送货出库', color: 'error', icon: <ArrowDownOutlined /> },
  advance_delivery_cancel: { text: '先送货作废回补', color: 'success', icon: <ArrowUpOutlined /> },
  adjust: { text: '库存调整', color: 'processing', icon: <SwapOutlined /> },
  transfer: { text: '库存调拨', color: 'default', icon: <SwapOutlined /> }
};

// 列表与详情共用单据名称，避免显示内部英文标识。
const refTypeText: Record<string, string> = {
  purchase: '采购单',
  purchase_in: '采购单',
  purchase_return: '采购退货',
  sales: '销售单',
  sales_out: '销售单',
  sales_return: '销售退货',
  delivery: '送货单',
  advance_delivery: '先送货单',
  stocktake: '库存盘点单',
  adjust: '调整单'
};

// 快捷日期范围
const datePresets = [
  { label: '今天', value: [dayjs().startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '昨天', value: [dayjs().subtract(1, 'day').startOf('day'), dayjs().subtract(1, 'day').endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '近7天', value: [dayjs().subtract(7, 'day').startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '近30天', value: [dayjs().subtract(30, 'day').startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '本月', value: [dayjs().startOf('month'), dayjs().endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '上月', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs] },
];

const StockLogs: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<StockLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  // 筛选条件
  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>();
  const [categoryFilter, setCategoryFilter] = useState<number>();
  const [productFilter, setProductFilter] = useState<number>();
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null);

  // 统计数据
  const [stats, setStats] = useState({
    totalIn: 0,
    totalOut: 0,
    purchaseIn: 0,
    salesOut: 0
  });

  // 详情弹窗
  const [detailVisible, setDetailVisible] = useState(false);
  const [currentLog, setCurrentLog] = useState<StockLog | null>(null);

  // 加载分类列表
  useEffect(() => {
    const loadFilterData = async () => {
      const [categoriesRes, productsRes] = await Promise.all([
        categoryService.getAllCategories(),
        productService.getProducts({}),
      ]);

      if (categoriesRes.success && categoriesRes.data) {
        setCategories(categoriesRes.data);
      }

      if (productsRes.success && productsRes.data) {
        setProducts(productsRes.data.list || []);
      }
    };

    void loadFilterData();
  }, []);

  // 获取流水列表
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = buildStockLogParams(
        { keyword, typeFilter, categoryFilter, productFilter, dateRange },
        { page, pageSize },
      );

      const res = await stockService.getLogs(params);
      if (res.success && res.data) {
        setData(res.data.list);
        setTotal(res.data.total);

        // 计算统计数据
        const list = res.data.list;
        const totalIn = list.filter(l => l.quantity > 0).reduce((sum, l) => sum + l.quantity, 0);
        const totalOut = list.filter(l => l.quantity < 0).reduce((sum, l) => sum + Math.abs(l.quantity), 0);
        const purchaseIn = list.filter(l => l.type === 'purchase_in').reduce((sum, l) => sum + l.quantity, 0);
        const salesOut = list.filter(l => l.type === 'sales_out').reduce((sum, l) => sum + Math.abs(l.quantity), 0);
        setStats({ totalIn, totalOut, purchaseIn, salesOut });
      }
    } catch (error) {
      clientLogger.error('获取流水列表失败:', error);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, keyword, typeFilter, categoryFilter, productFilter, dateRange]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 搜索处理
  const handleSearch = () => {
    setPage(1);
    fetchData();
  };

  // 重置筛选
  const handleReset = () => {
    setKeyword('');
    setTypeFilter(undefined);
    setCategoryFilter(undefined);
    setProductFilter(undefined);
    setDateRange(null);
    setPage(1);
  };

  // 导出流水
  const handleExport = async () => {
    try {
      message.loading({ content: '正在导出...', key: 'export' });
      const params = buildStockLogParams({ keyword, typeFilter, categoryFilter, productFilter, dateRange });

      const res = await stockService.exportLogs(params);

      const blob = new Blob([res], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `库存流水_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      message.success({ content: '导出成功', key: 'export' });
    } catch (_error) {
      message.error({ content: '导出失败', key: 'export' });
    }
  };

  // 查看关联单据
  const handleViewRef = (log: StockLog) => {
    if (!log.refType || !log.refId) {
      message.info('无关联单据');
      return;
    }

    switch (log.refType) {
      case 'purchase':
      case 'purchase_in':
      case 'purchase_return':
        navigate(`/purchase/${log.refId}`);
        break;
      case 'sales':
      case 'sales_out':
      case 'sales_return':
        navigate(`/sales/${log.refId}`);
        break;
      case 'delivery':
        navigate(`/deliveries/${log.refId}`);
        break;
      case 'adjust':
        // 打开调整单详情
        setCurrentLog(log);
        setDetailVisible(true);
        break;
      case 'stocktake':
        navigate(`/stock?tab=stocktake&stocktakeId=${log.refId}`);
        break;
      default:
        message.info('未知单据类型');
    }
  };

  // 表格列定义
  const columns: ColumnsType<StockLog> = [
    {
      title: '时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{dayjs(v).format('YYYY-MM-DD HH:mm:ss')}</span>
    },
    {
      title: '商品编码',
      dataIndex: ['product', 'code'],
      width: 120
    },
    {
      title: '商品名称',
      dataIndex: ['product', 'name'],
      width: 200,
      ellipsis: true
    },
    {
      title: '分类',
      dataIndex: ['product', 'category', 'name'],
      width: 100,
      render: (v: string) => v || '-'
    },
    {
      title: '类型',
      dataIndex: 'type',
      width: 120,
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
      title: '变动数量',
      dataIndex: 'quantity',
      width: 100,
      align: 'right' as const,
      render: (v: number) => (
        <Text strong style={{ color: v > 0 ? '#52c41a' : '#ff4d4f' }}>
          {v > 0 ? '+' : ''}{v}
        </Text>
      )
    },
    {
      title: '变动前',
      dataIndex: 'beforeQty',
      width: 80,
      align: 'right' as const
    },
    {
      title: '变动后',
      dataIndex: 'afterQty',
      width: 80,
      align: 'right' as const
    },
    {
      title: '关联单据',
      width: 120,
      render: (_value: unknown, record) => {
        if (!record.refType || !record.refId) return '-';
        const label = refTypeText[record.refType] || record.refType;
        if (record.refType === 'advance_delivery') return <Text>{label}</Text>;
        return (
          <Button
            type="link"
            size="small"
            icon={<FileTextOutlined />}
            onClick={() => handleViewRef(record)}
          >
            {label}
          </Button>
        );
      }
    },
    {
      title: '备注',
      dataIndex: 'remark',
      ellipsis: true,
      render: (v: string) => v || '-'
    },
  ];

  return (
    <>
      {/* 筛选区域 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Row gutter={[16, 16]} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="搜索商品编码/名称"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                onPressEnter={handleSearch}
                style={{ width: 180 }}
                allowClear
                prefix={<SearchOutlined />}
              />
              <Select
                placeholder="流水类型"
                value={typeFilter}
                onChange={setTypeFilter}
                options={Object.entries(typeConfig).map(([value, { text }]) => ({ label: text, value }))}
                style={{ width: 130 }}
                allowClear
              />
              <Select
                placeholder="选择分类"
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={categories.map(c => ({ label: c.name, value: c.id }))}
                style={{ width: 130 }}
                allowClear
                showSearch
                optionFilterProp="label"
              />
              <Select
                placeholder="选择商品"
                value={productFilter}
                onChange={setProductFilter}
                options={products.map(p => ({ label: `${p.code} - ${p.name}`, value: p.id }))}
                style={{ width: 200 }}
                allowClear
                showSearch
                optionFilterProp="label"
              />
              <RangePicker
                placeholder={['开始日期', '结束日期']}
                value={dateRange}
                onChange={(dates) => setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null)}
                presets={datePresets}
                style={{ width: 260 }}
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
              <Button icon={<ExportOutlined />} onClick={handleExport}>
                导出
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>

      {/* 统计卡片 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="info">
            <Statistic
              title={<span className="refined-summary-label">流水记录</span>}
              value={total}
              valueRender={value => <span className="refined-summary-value">{value}</span>}
              suffix="条"
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="success">
            <Statistic
              title={<span className="refined-summary-label">入库总量</span>}
              value={stats.totalIn}
              suffix="件"
              prefix={<ArrowUpOutlined className="refined-summary-icon" />}
              valueStyle={{ color: '#52c41a' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="neutral">
            <Statistic
              title={<span className="refined-summary-label">出库总量</span>}
              value={stats.totalOut}
              suffix="件"
              prefix={<ArrowDownOutlined className="refined-summary-icon" />}
              valueStyle={{ color: '#ff4d4f' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone={stats.totalIn - stats.totalOut >= 0 ? 'success' : 'danger'}>
            <Statistic
              title={<span className="refined-summary-label">净入库</span>}
              value={stats.totalIn - stats.totalOut}
              suffix="件"
              valueStyle={{ color: stats.totalIn - stats.totalOut >= 0 ? '#52c41a' : '#ff4d4f' }}
            />
          </Card>
        </Col>
      </Row>

      {/* 数据表格 */}
      <Table
        columns={columns}
        dataSource={data}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1500 }}
        pagination={{
          current: page,
          total,
          pageSize,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total, range) => `第 ${range[0]}-${range[1]} 条，共 ${total} 条`,
          onChange: (p, ps) => {
            setPage(p);
            setPageSize(ps);
          }
        }}
        rowClassName={(record) => {
          if (record.quantity > 0) return 'ant-table-row-in';
          return 'ant-table-row-out';
        }}
      />

      {/* 流水详情弹窗 */}
      <Modal
        title="流水详情"
        open={detailVisible}
        onCancel={() => setDetailVisible(false)}
        footer={null}
        width={600}
      >
        {currentLog && (
          <Descriptions column={2} bordered size="small">
            <Descriptions.Item label="流水时间" span={2}>
              {dayjs(currentLog.createdAt).format('YYYY-MM-DD HH:mm:ss')}
            </Descriptions.Item>
            <Descriptions.Item label="商品编码">
              {currentLog.product?.code}
            </Descriptions.Item>
            <Descriptions.Item label="商品名称">
              {currentLog.product?.name}
            </Descriptions.Item>
            <Descriptions.Item label="流水类型">
              <Tag color={typeConfig[currentLog.type]?.color}>
                {typeConfig[currentLog.type]?.text}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="变动数量">
              <Text strong style={{ color: currentLog.quantity > 0 ? '#52c41a' : '#ff4d4f' }}>
                {currentLog.quantity > 0 ? '+' : ''}{currentLog.quantity}
              </Text>
            </Descriptions.Item>
            <Descriptions.Item label="变动前库存">
              {currentLog.beforeQty}
            </Descriptions.Item>
            <Descriptions.Item label="变动后库存">
              {currentLog.afterQty}
            </Descriptions.Item>
            <Descriptions.Item label="关联单据类型">
              {currentLog.refType ? refTypeText[currentLog.refType] || currentLog.refType : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="关联单据ID">
              {currentLog.refId || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="备注" span={2}>
              {currentLog.remark || '-'}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Modal>

      <style>{`
        .ant-table-row-in {
          background-color: #f6ffed;
        }
        .ant-table-row-out {
          background-color: #fff2f0;
        }
      `}</style>
    </>
  );
};

export default StockLogs;
