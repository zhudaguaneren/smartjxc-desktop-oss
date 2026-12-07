import React, { useEffect, useState, useCallback, useRef } from 'react';
import Decimal from 'decimal.js';
import { Table, Button, Space, Card, Tag, Input, Select, Row, Col, Typography, Statistic, message, Modal, Form, InputNumber, Checkbox, Alert } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  SearchOutlined,
  ReloadOutlined,
  ShoppingCartOutlined,
  SettingOutlined,
  WarningOutlined,
  AlertOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { stockService, type StockWarningItem as Product, type StockWarningSettingsPayload, type StockWarningSummary } from '../../services/stocks';
import { categoryService, type Category } from '../../services/categories';
import { supplierService, type Supplier } from '../../services/suppliers';
import { purchaseService } from '../../services/purchases';
import { clientLogger } from '../../utils/logger';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import DEFAULT_STOCK_WARNING_SETTINGS from '@shared/contracts/stock-warning.defaults.json';

const { Text } = Typography;

const EMPTY_WARNING_SUMMARY: StockWarningSummary = { totalProducts: 0, outOfStock: 0, severe: 0, warning: 0 };
const metricButtonStyle: React.CSSProperties = {
  display: 'block', width: '100%', border: 0, padding: 0, textAlign: 'left',
  background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer',
};

interface PurchaseDraftItem {
  product: Product;
  quantity: number;
  supplierId?: number;
  price: number;
}

type ErrorWithMessage = { message?: string };

const getErrorMessage = (error: unknown, fallbackMessage: string) =>
  typeof error === 'object' && error !== null && 'message' in error && typeof (error as ErrorWithMessage).message === 'string'
    ? (error as ErrorWithMessage).message || fallbackMessage
    : fallbackMessage;

const StockWarning: React.FC = () => {
  const _navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<StockWarningSummary>(EMPTY_WARNING_SUMMARY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  // 筛选条件
  const [keyword, setKeyword] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<number>();
  const [warningLevel, setWarningLevel] = useState<string>();

  // 选中的商品
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [selectedRows, setSelectedRows] = useState<Product[]>([]);

  // 弹窗状态
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [purchaseVisible, setPurchaseVisible] = useState(false);
  const [purchaseItems, setPurchaseItems] = useState<PurchaseDraftItem[]>([]);

  // 预警设置
  const [settings, setSettings] = useState<StockWarningSettingsPayload>({ ...DEFAULT_STOCK_WARNING_SETTINGS });

  const [settingsForm] = Form.useForm<StockWarningSettingsPayload>();
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const settingsSavingRef = useRef(false);
  const settingsLifecycle = useRef({ active: true, revision: 0 });
  const settingsRequest = useLatestRequest();
  const listRequest = useLatestRequest();

  const loadSettings = useCallback(async () => {
    if (settingsSavingRef.current) return;
    setSettingsLoading(true);
    setSettingsError('');
    const result = await settingsRequest.run(
      () => stockService.getWarningSettings(),
      response => {
        if (!response.success || !response.data) throw new Error(response.message || '读取预警设置失败');
        setSettings(response.data);
        setSettingsReady(true);
      },
      error => setSettingsError(getErrorMessage(error, '读取预警设置失败')),
    );
    if (result.isLatest) setSettingsLoading(false);
  }, [settingsRequest]);

  useEffect(() => {
    if (settingsVisible) settingsForm.setFieldsValue(settings);
  }, [settings, settingsForm, settingsVisible]);

  useEffect(() => {
    settingsLifecycle.current.active = true;
    void loadSettings();
    const lifecycle = settingsLifecycle.current;
    return () => { lifecycle.active = false; lifecycle.revision += 1; };
  }, [loadSettings]);

  // 加载分类列表
  useEffect(() => {
    categoryService.getAllCategories().then((res) => {
      if (res.success && res.data) {
        setCategories(res.data);
      }
    });
    supplierService.getAllSuppliers().then((res) => {
      if (res.success && res.data) {
        setSuppliers(res.data);
      }
    });
  }, []);

  // 获取预警商品列表
  const fetchData = useCallback(async () => {
    if (!settingsReady || !settings.enableWarning) {
      listRequest.invalidate();
      setData([]);
      setTotal(0);
      setSummary(EMPTY_WARNING_SUMMARY);
      setSelectedRowKeys([]);
      setSelectedRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const result = await listRequest.run(async () => {
      const params: {
        page: number;
        pageSize: number;
        keyword?: string;
        categoryId?: number;
        level?: string;
      } = { page, pageSize };
      if (keyword) params.keyword = keyword;
      if (categoryFilter) params.categoryId = categoryFilter;
      if (warningLevel) params.level = warningLevel;

      return stockService.getWarningList(params);
    }, res => {
      if (res.success && res.data) {
        setData(res.data.list);
        setTotal(res.data.total);
        setSummary(res.data.summary);
      }
    }, error => {
      clientLogger.error('获取预警列表失败:', error);
    });
    if (result.isLatest) setLoading(false);
  }, [page, pageSize, keyword, categoryFilter, warningLevel, listRequest, settingsReady, settings]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 搜索处理
  const handleSearch = () => {
    if (page !== 1) setPage(1);
    else void fetchData();
  };

  const handleWarningLevelChange = (level: string | undefined) => {
    setWarningLevel(level);
    setPage(1);
  };

  // 重置筛选
  const handleReset = () => {
    setKeyword('');
    setCategoryFilter(undefined);
    setWarningLevel(undefined);
    setPage(1);
  };

  // 获取预警级别
  const getWarningLevel = (product: Product) => {
    if (product.stockQty <= 0) return { level: 'critical', text: '缺货', color: '#a33d36' };
    const stockPercent = new Decimal(product.stockQty).mul(100);
    const warningStock = new Decimal(product.minStock);
    if (stockPercent.lte(warningStock.mul(settings.warningLevel2))) return { level: 'severe', text: '严重', color: '#9c582b' };
    if (stockPercent.lte(warningStock.mul(settings.warningLevel1))) return { level: 'warning', text: '预警', color: '#8d6a20' };
    return { level: 'normal', text: '正常', color: '#347454' };
  };

  // 一键采购
  const handleQuickPurchase = (product: Product) => {
    const suggestedQty = settings.autoCreatePurchase
      ? Math.max(product.minStock - product.stockQty, settings.defaultPurchaseQty) : 1;
    setPurchaseItems([{
      product,
      quantity: suggestedQty,
      supplierId: product.defaultSupplierId,
      price: product.costPrice
    }]);
    setPurchaseVisible(true);
  };

  // 批量采购
  const handleBatchPurchase = () => {
    if (selectedRows.length === 0) {
      message.warning('请选择要采购的商品');
      return;
    }
    const items = selectedRows.map(product => ({
      product,
      quantity: settings.autoCreatePurchase
        ? Math.max(product.minStock - product.stockQty, settings.defaultPurchaseQty) : 1,
      supplierId: product.defaultSupplierId,
      price: product.costPrice
    }));
    setPurchaseItems(items);
    setPurchaseVisible(true);
  };

  // 确认采购
  const handleConfirmPurchase = async () => {
    try {
      // 检查是否所有商品都选择了供应商
      const missingSupplier = purchaseItems.find(item => !item.supplierId);
      if (missingSupplier) {
        message.error(`商品 "${missingSupplier.product.name}" 未选择供应商`);
        return;
      }

      // 按供应商分组创建采购单
      const supplierGroups = new Map<number, { productId: number; quantity: number; price: number }[]>();
      purchaseItems.forEach((item) => {
        const supplierId = item.supplierId!;
        if (!supplierGroups.has(supplierId)) {
          supplierGroups.set(supplierId, []);
        }
        supplierGroups.get(supplierId)!.push({
          productId: item.product.id,
          quantity: item.quantity,
          price: Number(item.price)
        });
      });

      // 创建采购单
      let createdCount = 0;
      for (const [supplierId, groupItems] of supplierGroups) {
        const res = await purchaseService.createPurchase({
          supplierId,
          items: groupItems,
          remark: '库存预警自动生成'
        });
        if (!res.success) {
          throw new Error(res.message || '创建采购单失败');
        }
        createdCount++;
      }

      message.success(`成功创建 ${createdCount} 个采购单`);
      setPurchaseVisible(false);
      setSelectedRowKeys([]);
      setSelectedRows([]);
      fetchData();
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '创建采购单失败'));
    }
  };

  // 保存预警设置
  const handleSaveSettings = async () => {
    if (settingsSavingRef.current || settingsLoading || !settingsReady || settingsError) return;
    settingsSavingRef.current = true;
    setSettingsSaving(true);
    const revision = settingsLifecycle.current.revision;
    try {
      const values = await settingsForm.validateFields();
      if (!settingsLifecycle.current.active || settingsLifecycle.current.revision !== revision) return;
      await settingsRequest.run(
        () => stockService.saveWarningSettings(values),
        response => {
          if (!response.success || !response.data) throw new Error(response.message || '保存预警设置失败');
          setSettings(response.data);
          settingsForm.setFieldsValue(response.data);
          setSettingsVisible(false);
          message.success('设置保存成功');
        },
        error => message.error(getErrorMessage(error, '保存预警设置失败')),
      );
    } catch (error) {
      if (settingsLifecycle.current.active && settingsLifecycle.current.revision === revision &&
          !(typeof error === 'object' && error !== null && 'errorFields' in error)) {
        message.error(getErrorMessage(error, '保存预警设置失败'));
      }
    } finally {
      if (settingsLifecycle.current.active && settingsLifecycle.current.revision === revision) {
        settingsSavingRef.current = false;
        setSettingsSaving(false);
      }
    }
  };

  // 表格列定义
  const columns: ColumnsType<Product> = [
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
      ellipsis: true
    },
    {
      title: '分类',
      dataIndex: ['category', 'name'],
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
      width: 100,
      align: 'right' as const,
      render: (stockQty: number, record: Product) => {
        const warning = getWarningLevel(record);
        return (
          <Text strong style={{ color: warning.color }}>
            {stockQty}
          </Text>
        );
      }
    },
    {
      title: '预警库存',
      dataIndex: 'minStock',
      width: 100,
      align: 'right' as const
    },
    {
      title: '缺口数量',
      width: 100,
      align: 'right' as const,
      render: (_value: unknown, record: Product) => {
        const gap = record.minStock - record.stockQty;
        return gap > 0 ? <Text type="danger">-{gap}</Text> : <Text type="success">+{-gap}</Text>;
      }
    },
    {
      title: '预警级别',
      width: 100,
      render: (_value: unknown, record: Product) => {
        const warning = getWarningLevel(record);
        return (
          <Tag color={warning.color} icon={warning.level === 'critical' ? <AlertOutlined /> : <WarningOutlined />}>
            {warning.text}
          </Tag>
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
      title: '建议采购',
      width: 100,
      align: 'right' as const,
      render: (_value: unknown, record: Product) => {
        if (!settings.autoCreatePurchase) return <Text type="secondary">未启用</Text>;
        const qty = Math.max(record.minStock - record.stockQty, settings.defaultPurchaseQty);
        return qty > 0 ? qty : '-';
      }
    },
    {
      title: '操作',
      width: 120,
      fixed: 'right' as const,
      render: (_value: unknown, record: Product) => (
        <Space>
          <Button
            type="link"
            size="small"
            icon={<ShoppingCartOutlined />}
            onClick={() => handleQuickPurchase(record)}
          >
            采购
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className="management-workspace stock-warning-workspace">
      <header className="management-page-heading">
        <h1>库存预警</h1>
        <p>跟进库存缺口与补货需求，按预警级别安排采购。</p>
      </header>
      {settingsError && !settingsVisible && <Alert type="error" showIcon message={settingsError} style={{ marginBottom: 16 }}
        action={<Button size="small" loading={settingsLoading} onClick={() => void loadSettings()}>重试读取设置</Button>} />}
      {settingsReady && !settings.enableWarning && <Alert type="info" showIcon message="库存预警已关闭，可在预警设置中重新启用。" style={{ marginBottom: 16 }} />}
      {/* 统计卡片 */}
      <p className="stock-summary-note">统计覆盖当前搜索和分类的全部预警商品；切换级别仅筛选明细。</p>
      <Row gutter={0} className="stock-warning-summary" aria-label="库存预警汇总">
        <Col xs={24} sm={12} lg={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="info">
            <Statistic
              title="预警商品总数"
              value={summary.totalProducts}
              valueRender={value => <span className="refined-summary-value">{value}</span>}
              suffix="种"
              prefix={<WarningOutlined className="refined-summary-icon" />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="danger">
            <button type="button" aria-label="筛选缺货" aria-pressed={warningLevel === 'critical'} style={metricButtonStyle} className="stock-warning-metric refined-summary-action" onClick={() => handleWarningLevelChange('critical')}>
              <Statistic
                title="缺货"
                value={summary.outOfStock}
                valueRender={value => <span className="refined-summary-value">{value}</span>}
                suffix="种"
                prefix={<AlertOutlined className="refined-summary-icon" />}
              />
            </button>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="danger">
            <button type="button" aria-label="筛选严重预警" aria-pressed={warningLevel === 'severe'} style={metricButtonStyle} className="stock-warning-metric refined-summary-action" onClick={() => handleWarningLevelChange('severe')}>
              <Statistic
                title="严重预警"
                value={summary.severe}
                valueRender={value => <span className="refined-summary-value">{value}</span>}
                suffix="种"
              />
            </button>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="warning">
            <button type="button" aria-label="筛选一般预警" aria-pressed={warningLevel === 'warning'} style={metricButtonStyle} className="stock-warning-metric refined-summary-action" onClick={() => handleWarningLevelChange('warning')}>
              <Statistic
                title="一般预警"
                value={summary.warning}
                valueRender={value => <span className="refined-summary-value">{value}</span>}
                suffix="种"
              />
            </button>
          </Card>
        </Col>
      </Row>

      {/* 筛选区域 */}
      <section className="management-filter-panel stock-warning-filters" aria-label="预警筛选与操作">
        <Row gutter={[16, 16]} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                aria-label="搜索预警商品"
                className="stock-warning-keyword"
                placeholder="搜索编码/名称"
                value={keyword}
                onChange={e => { setKeyword(e.target.value); setPage(1); }}
                onPressEnter={handleSearch}
                style={{ width: 200 }}
                allowClear
                prefix={<SearchOutlined />}
              />
              <Select
                aria-label="预警商品分类"
                placeholder="选择分类"
                value={categoryFilter}
                onChange={value => { setCategoryFilter(value); setPage(1); }}
                options={categories.map(c => ({ label: c.name, value: c.id }))}
                style={{ width: 150 }}
                allowClear
                showSearch
                optionFilterProp="label"
              />
              <Select
                aria-label="预警级别"
                placeholder="预警级别"
                value={warningLevel}
                onChange={handleWarningLevelChange}
                options={[
                  { label: '缺货', value: 'critical' },
                  { label: '严重', value: 'severe' },
                  { label: '预警', value: 'warning' }
                ]}
                style={{ width: 120 }}
                allowClear
              />
            </Space>
          </Col>
          <Col>
            <Space wrap>
              <Button icon={<SearchOutlined />} onClick={handleSearch}>
                搜索
              </Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>
                重置
              </Button>
              <Button
                icon={<ThunderboltOutlined />}
                type="primary"
                disabled={selectedRowKeys.length === 0}
                onClick={handleBatchPurchase}
              >
                批量采购 {selectedRowKeys.length > 0 && `(${selectedRowKeys.length})`}
              </Button>
              <Button icon={<SettingOutlined />} disabled={!settingsReady || settingsLoading} onClick={() => {
                setSettingsVisible(true);
                void loadSettings();
              }}>
                预警设置
              </Button>
            </Space>
          </Col>
        </Row>
      </section>

      {/* 数据表格 */}
      <ManagementTable
        heading="预警商品"
        count={total}
        columns={columns}
        dataSource={data}
        rowKey="id"
        loading={loading || settingsLoading}
        scroll={{ x: 1400 }}
        rowSelection={{
          selectedRowKeys,
          onChange: (keys, rows) => {
            setSelectedRowKeys(keys);
            setSelectedRows(rows);
          }
        }}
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
          const warning = getWarningLevel(record);
          if (warning.level === 'critical') return 'ant-table-row-critical';
          if (warning.level === 'severe') return 'ant-table-row-severe';
          return '';
        }}
      />

      {/* 预警设置弹窗 */}
      <Modal
        title="预警设置"
        open={settingsVisible}
        onOk={handleSaveSettings}
        okText="保存设置"
        cancelText="取消"
        confirmLoading={settingsSaving}
        okButtonProps={{ disabled: settingsLoading || !settingsReady || Boolean(settingsError) }}
        cancelButtonProps={{ disabled: settingsSaving }}
        closable={!settingsSaving}
        maskClosable={!settingsSaving}
        keyboard={!settingsSaving}
        onCancel={() => { if (!settingsSavingRef.current) setSettingsVisible(false); }}
        width={500}
      >
        {settingsError && <Alert type="error" showIcon message={settingsError} style={{ marginBottom: 16 }}
          action={<Button size="small" loading={settingsLoading} onClick={() => void loadSettings()}>重试读取设置</Button>} />}
        <Form
          form={settingsForm}
          layout="vertical"
          initialValues={settings}
          disabled={settingsLoading || settingsSaving || Boolean(settingsError)}
        >
          <Form.Item name="enableWarning" valuePropName="checked">
            <Checkbox>启用库存预警</Checkbox>
          </Form.Item>
          <Form.Item
            name="warningLevel1"
            label="一级预警阈值"
            extra="当库存 ≤ 预警库存 × 阈值% 时触发一般预警"
            rules={[{ required: true, message: '请输入一级预警阈值' }, { type: 'number', min: 50, max: 150, message: '一级预警阈值须在 50 至 150 之间' }]}
          >
            <InputNumber min={50} max={150} addonAfter="%" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            name="warningLevel2"
            label="二级预警阈值"
            extra="当库存 ≤ 预警库存 × 阈值% 时触发严重预警"
            dependencies={['warningLevel1']}
            rules={[{ required: true, message: '请输入二级预警阈值' }, { type: 'number', min: 10, max: 100, message: '二级预警阈值须在 10 至 100 之间' }, ({ getFieldValue }) => ({
              validator: (_, value: number) => value <= getFieldValue('warningLevel1')
                ? Promise.resolve() : Promise.reject(new Error('二级预警阈值不能大于一级预警阈值')),
            })]}
          >
            <InputNumber min={10} max={100} addonAfter="%" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            name="defaultPurchaseQty"
            label="默认采购数量"
            extra="快速采购时的默认建议数量"
            rules={[{ required: true, message: '请输入默认采购数量' }, { type: 'integer', min: 1, max: 2147483647, message: '默认采购数量须为 1 至 2147483647 的整数' }]}
          >
            <InputNumber min={1} max={2147483647} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="autoCreatePurchase" valuePropName="checked" extra="开启后自动计算建议数量并预填；关闭后请手动填写数量。采购单始终需要确认创建。">
            <Checkbox>自动计算采购建议</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      {/* 采购确认弹窗 */}
      <Modal
        title="确认采购"
        open={purchaseVisible}
        onOk={handleConfirmPurchase}
        onCancel={() => setPurchaseVisible(false)}
        width={1100}
      >
        <Table
          dataSource={purchaseItems}
          rowKey={(record) => record.product.id}
          pagination={false}
          size="small"
          columns={[
            { title: '商品编码', dataIndex: ['product', 'code'], width: 120 },
            { title: '商品名称', dataIndex: ['product', 'name'], width: 200, ellipsis: true },
            { title: '当前库存', dataIndex: ['product', 'stockQty'], width: 100 },
            { title: '预警库存', dataIndex: ['product', 'minStock'], width: 100 },
            {
              title: '采购单价',
              dataIndex: 'price',
              width: 120,
              render: (price: number, record, index) => (
                <InputNumber
                  min={0}
                  step={0.01}
                  value={price}
                  onChange={(val) => {
                    const newItems = [...purchaseItems];
                    newItems[index].price = val ?? 0;
                    setPurchaseItems(newItems);
                  }}
                />
              )
            },
            {
              title: '采购数量',
              dataIndex: 'quantity',
              width: 120,
              render: (qty: number, record, index) => (
                <InputNumber
                  aria-label={`商品${record.product.name}采购数量`}
                  min={1}
                  value={qty}
                  onChange={(val) => {
                    const newItems = [...purchaseItems];
                    newItems[index].quantity = val || 1;
                    setPurchaseItems(newItems);
                  }}
                />
              )
            },
            {
              title: '供应商',
              dataIndex: 'supplierId',
              width: 200,
              render: (supplierId: number, record, index) => (
                <Select
                  value={supplierId}
                  onChange={(val) => {
                    const newItems = [...purchaseItems];
                    newItems[index].supplierId = val;
                    setPurchaseItems(newItems);
                  }}
                  options={suppliers.map(s => ({ label: s.name, value: s.id }))}
                  style={{ width: '100%' }}
                  placeholder="选择供应商"
                  allowClear
                />
              )
            },
            {
              title: '采购金额',
              width: 100,
              render: (_value: unknown, record: PurchaseDraftItem) => (
                <Text strong>¥{(record.quantity * Number(record.price)).toFixed(2)}</Text>
              )
            }
          ]}
          summary={(data) => {
            const totalQty = data.reduce((sum, item) => sum + item.quantity, 0);
            const totalAmount = data.reduce((sum, item) => sum + item.quantity * Number(item.price), 0);
            return (
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={4}>
                  <Text strong>合计</Text>
                </Table.Summary.Cell>
                <Table.Summary.Cell index={1}>
                  <Text strong>{totalQty}</Text>
                </Table.Summary.Cell>
                <Table.Summary.Cell index={2} />
                <Table.Summary.Cell index={3}>
                  <Text strong type="danger">¥{totalAmount.toFixed(2)}</Text>
                </Table.Summary.Cell>
              </Table.Summary.Row>
            );
          }}
        />
      </Modal>


    </div>
  );
};

export default StockWarning;
