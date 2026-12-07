import { ManagementWorkspace, ManagementMetricCard as MetricCard, ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import { PageReveal } from '../../components/Workspace/PageReveal';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Alert, Button, Empty, Space, Card, Tag, Input, Select, Row, Col, Typography, Statistic, message, Tooltip, Progress } from 'antd';
import type { TableProps } from 'antd';
import type { SortOrder } from 'antd/es/table/interface';
import dayjs from 'dayjs';
import {
  SearchOutlined,
  ReloadOutlined,
  ExportOutlined,
  WarningOutlined,
  PieChartOutlined,
  DatabaseOutlined,
  InboxOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import {
  stockService,
  type StockDistributionItem,
  type StockProductRecord as Product,
  type StockSummaryStats as SummaryStats,
} from '../../services/stocks';
import { categoryService, type Category } from '../../services/categories';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { clientLogger } from '../../utils/logger';
import { buildStockQueryParams } from './stockQueryParams';

const { Text } = Typography;
// 库存状态配置
const stockStatusConfig = {
  normal: { text: '正常', color: 'success' },
  warning: { text: '预警', color: 'warning' },
  zero: { text: '缺货', color: 'error' }
};


const StockQuery: React.FC = () => {
  const _navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLoadedData, setHasLoadedData] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportPending = useRef(false);
  const [data, setData] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [categories, setCategories] = useState<Category[]>([]);
  const queryRequest = useLatestRequest();

  // 筛选条件
  const [keywordDraft, setKeywordDraft] = useState('');
  const [keyword, setKeyword] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<number>();
  const [stockStatus, setStockStatus] = useState<string>();
  const [showDistribution, setShowDistribution] = useState(false);
  const [sortField, setSortField] = useState<string>();
  const [sortOrder, setSortOrder] = useState<SortOrder>();

  // 汇总统计
  const [summaryStats, setSummaryStats] = useState<SummaryStats>({
    totalProducts: 0,
    totalStock: 0,
    totalValue: 0,
    warningCount: 0,
    zeroStockCount: 0
  });

  // 库存分布数据
  const [distribution, setDistribution] = useState<StockDistributionItem[]>([]);

  // 加载分类列表
  useEffect(() => {
    categoryService.getAllCategories().then((res) => {
      if (res.success && res.data) {
        setCategories(res.data);
      }
    });
  }, []);

  // 获取库存列表
  const fetchData = useCallback(async () => {
    setLoading(true);
    const params = buildStockQueryParams(
      { keyword, categoryFilter, stockStatus, sortField, sortOrder },
      { page, pageSize },
    );

    // 列表、统计和加载状态只接受当前筛选的最后一次请求。
    await queryRequest.run(
      async () => {
        const response = await stockService.queryStocks(params);
        if (!response.success || !response.data) throw new Error(response.message || '获取库存列表失败');
        return response;
      },
      (res) => {
        if (res.success && res.data) {
          setData(res.data.list);
          setTotal(res.data.total);
          setSummaryStats(res.data.summary || {
            totalProducts: 0,
            totalStock: 0,
            totalValue: 0,
            warningCount: 0,
            zeroStockCount: 0
          });
          setDistribution(res.data.distribution || []);
          setHasLoadedData(true);
          setLoadError(null);
        }
        setLoading(false);
      },
      (error) => {
        clientLogger.error('获取库存列表失败:', error);
        setLoadError(error instanceof Error ? error.message : '获取库存列表失败');
        setLoading(false);
      }
    );
  }, [page, pageSize, keyword, categoryFilter, stockStatus, sortField, sortOrder, queryRequest]);

  useEffect(() => {
    fetchData();
    // 筛选变化或卸载时使在途请求失效，也覆盖 StrictMode 的清理重挂载。
    return () => queryRequest.invalidate();
  }, [fetchData, queryRequest]);

  // 搜索处理
  const handleSearch = () => {
    const nextKeyword = keywordDraft.trim();
    if (page === 1 && keyword === nextKeyword) {
      fetchData();
    } else {
      setKeyword(nextKeyword);
      setPage(1);
    }
  };

  // 重置筛选
  const handleReset = () => {
    setKeywordDraft('');
    setKeyword('');
    setCategoryFilter(undefined);
    setStockStatus(undefined);
    setSortField(undefined);
    setSortOrder(undefined);
    setPage(1);
  };

  // 导出库存数据
  const handleExport = async () => {
    if (exportPending.current) return;
    exportPending.current = true;
    setExporting(true);
    try {
      message.loading({ content: '正在导出...', key: 'export' });
      const params = buildStockQueryParams({ keyword, categoryFilter, stockStatus, sortField, sortOrder });

      const blob = await stockService.exportStocks(params);

      // 创建下载链接
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `库存明细_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // 留出浏览器读取下载地址的时间，随后释放资源。
      window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);

      message.success({ content: '已生成当前筛选结果的 Excel 文件', key: 'export' });
    } catch (error) {
      message.error({ content: error instanceof Error ? error.message : '导出失败，请重试', key: 'export' });
    } finally {
      exportPending.current = false;
      setExporting(false);
    }
  };

  // 获取库存状态
  const getStockStatus = (product: Product) => {
    if (product.stockQty === 0) return 'zero';
    if (product.stockQty <= product.minStock) return 'warning';
    return 'normal';
  };

  // 表格列定义
  const columns: TableProps<Product>['columns'] = [
    {
      title: '商品编码',
      dataIndex: 'code',
      width: 120,
      fixed: 'left' as const
    },
    {
      title: '商品名称',
      dataIndex: 'name',
      width: 200,
      ellipsis: true,
      render: (text: string) => <Text strong>{text}</Text>
    },
    {
      title: '分类',
      dataIndex: ['category', 'name'],
      width: 100,
      render: (v: string) => <Tag className="stock-category-tag">{v || '-'}</Tag>
    },
    {
      title: '规格',
      dataIndex: 'spec',
      width: 100,
      render: (v: string) => v || '-'
    },
    {
      title: '单位',
      dataIndex: 'unit',
      width: 80,
      render: (v: string) => v || '-'
    },
    {
      title: '当前库存',
      dataIndex: 'stockQty',
      key: 'stockQty',
      width: 150,
      align: 'right' as const,
      sorter: true,
      sortOrder: sortField === 'stockQty' ? sortOrder : null,
      render: (stockQty: number, record: Product) => {
        const status = getStockStatus(record);
        const config = stockStatusConfig[status];
        let badgeClass = 'pill-badge-success';
        if (status === 'warning') badgeClass = 'pill-badge-warning';
        if (status === 'zero') badgeClass = 'pill-badge-error';

        return (
          <Space>
            <span className="stock-quantity">{stockQty}</span>
            <Tag className={`pill-badge ${badgeClass}`}>{config.text}</Tag>
          </Space>
        );
      }
    },
    {
      title: '预警库存',
      dataIndex: 'minStock',
      width: 100,
      align: 'right' as const,
      render: (v: number) => <span className="stock-muted">{v}</span>
    },
    {
      title: '库存占比',
      width: 150,
      render: (_value: unknown, record: Product) => {
        const percent = record.minStock > 0 ? Math.min(Math.round((record.stockQty / record.minStock) * 100), 200) : 100;
        let status: "success" | "normal" | "exception" | "active" = 'success';
        if (percent < 50) status = 'exception';
        return (
          <Tooltip title={`当前: ${record.stockQty} / 预警: ${record.minStock}`}>
            <Progress
              percent={Math.min(percent, 100)}
              size="small"
              status={status}
              showInfo={false}
              strokeWidth={6}
            />
          </Tooltip>
        );
      }
    },
    {
      title: '成本价',
      dataIndex: 'costPrice',
      width: 100,
      align: 'right' as const,
      render: (v: number) => `¥${Number(v).toFixed(2)}`
    },
    {
      title: '库存金额',
      width: 120,
      align: 'right' as const,
      render: (_value: unknown, record: Product) => (
        <Text strong className="stock-amount">¥{(record.stockQty * Number(record.costPrice)).toFixed(2)}</Text>
      )
    },
  ];

  const handleTableChange: TableProps<Product>['onChange'] = (_pagination, _filters, sorter, extra) => {
    if (extra.action !== 'sort') return;
    if (Array.isArray(sorter)) return;
    setSortField(sorter.order ? String(sorter.field || sorter.columnKey || '') : undefined);
    setSortOrder(sorter.order || undefined);
    setPage(1);
  };

  return (
    <ManagementWorkspace title="库存查询" description="查看商品库存与金额，及时跟进预警和缺货。">
      {loadError && <Alert
        type="error" showIcon message="库存加载失败"
        description={hasLoadedData ? '当前显示上次成功查询的库存与汇总，可能不符合最新筛选条件。' : '尚未获取库存数据，请重试。'}
        action={<Button onClick={() => void fetchData()} loading={loading}>重试库存查询</Button>}
      />}
      {/* 统计卡片 */}
      {hasLoadedData && <section className="management-stock-metrics stock-summary" aria-label="库存汇总">
          <MetricCard
            title="商品种类"
            value={summaryStats.totalProducts}
            suffix=" 种"
            icon={<DatabaseOutlined />}
            tone="primary" note="全部商品"
          />
          <MetricCard
            title="库存总量"
            value={summaryStats.totalStock}
            suffix=" 件"
            icon={<InboxOutlined />}
            tone="primary" note="全部商品"
          />
          <MetricCard
            title="库存总额"
            value={summaryStats.totalValue}
            precision={2}
            prefix="¥"
            icon={<PieChartOutlined />}
            tone="primary" note="全部商品"
          />
          <MetricCard
            title="预警商品"
            value={summaryStats.warningCount}
            suffix=" 种"
            icon={<WarningOutlined />}
            tone="warning" note="查看预警明细"
            onClick={() => { setStockStatus('warning'); setPage(1); }} selected={stockStatus === 'warning'}
          />
          <MetricCard
            title="缺货商品"
            value={summaryStats.zeroStockCount}
            suffix=" 种"
            icon={<WarningOutlined />}
            tone="danger" note="查看缺货明细"
            onClick={() => { setStockStatus('zero'); setPage(1); }} selected={stockStatus === 'zero'}
          />
      </section>}

      <section className="management-filter-panel" aria-label="库存筛选与操作">
        <div className="management-filter-row">
          <Input className="management-keyword" aria-label="搜索商品编码或名称" placeholder="搜索编码 / 名称" value={keywordDraft} onChange={e => setKeywordDraft(e.target.value)} onPressEnter={handleSearch} onClear={() => { setKeyword(''); setPage(1); }} allowClear prefix={<SearchOutlined />} />
          <Select className="management-customer-filter" aria-label="商品分类" placeholder="全部分类" value={categoryFilter} onChange={value => { setCategoryFilter(value); setPage(1); }} options={categories.map(c => ({ label: c.name, value: c.id }))} allowClear showSearch optionFilterProp="label" />
          <Select className="management-status-filter" aria-label="库存状态" placeholder="全部状态" value={stockStatus} onChange={value => { setStockStatus(value); setPage(1); }} options={[{ label: '正常', value: 'normal' }, { label: '预警', value: 'warning' }, { label: '缺货', value: 'zero' }]} allowClear />
          <Button icon={<SearchOutlined />} onClick={handleSearch}>查询</Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
        </div>
        <div className="management-actions-row">
          <Space wrap>
            <Button icon={<ExportOutlined />} onClick={handleExport} loading={exporting}>导出库存</Button>
            <Button icon={<PieChartOutlined />} type={showDistribution ? 'primary' : 'default'} onClick={() => setShowDistribution(!showDistribution)} aria-expanded={showDistribution} aria-controls="stock-distribution">
              {showDistribution ? '收起库存分布' : '查看库存分布'}
            </Button>
          </Space>
        </div>
      </section>

      {/* 库存分布 */}
      {showDistribution && hasLoadedData && (
        <PageReveal>
        <Card id="stock-distribution" className="management-distribution"
          size="small"
          title={<Space><PieChartOutlined /><span>库存分布概览</span></Space>}
        >
          <Row gutter={[16, 16]}>
            {distribution.map(item => (
              <Col xs={24} sm={12} lg={6} key={item.categoryName}>
                <div className="management-distribution-item">
                  <Statistic
                    title={item.categoryName || '未分类'}
                    value={item.stockQty}
                    suffix="件"
                    valueStyle={{ fontSize: 'calc(20px * var(--app-font-scale, 1))', fontWeight: 600 }}
                  />
                  <div className="stock-distribution-amount">
                    金额: ¥{item.stockValue.toFixed(2)}
                  </div>
                </div>
              </Col>
            ))}
          </Row>
        </Card>
        </PageReveal>
      )}

      {/* 数据表格 */}
      <ManagementTable heading="商品库存" count={total}
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          locale={{ emptyText: loadError ? '库存数据暂不可用' : loading ? '正在加载库存…' : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword || categoryFilter || stockStatus ? '没有匹配的库存商品' : '暂无库存商品'}>
              {(keyword || categoryFilter || stockStatus) && <Button onClick={handleReset}>清除筛选</Button>}
            </Empty>
          ) }}
          onChange={handleTableChange}
          scroll={{ x: 1400 }}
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
            const status = getStockStatus(record);
            let className = 'status-indicator-row';
            if (status === 'zero') className += ' status-zero';
            if (status === 'warning') className += ' status-warning';
            return className;
          }}
        />

    </ManagementWorkspace>
  );
};

export default StockQuery;
