import { ManagementMetricCard, ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import { PageReveal } from '../../components/Workspace/PageReveal';
import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import {
  Alert,
  Button,
  Space,
  Input,
  Modal,
  Form,
  InputNumber,
  Select,
  message,
  Row,
  Col,
  Tag,
  Tooltip,
  Badge,
  Typography,
  Dropdown,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  ExclamationCircleOutlined,
  ShoppingOutlined,
  AlertOutlined,
  AccountBookOutlined,
  FilterOutlined,
  EllipsisOutlined,
} from '@ant-design/icons';

import type { ColumnsType } from 'antd/es/table';

import { productService, type Product as ProductRecord } from '../../services/products';
import { useProductCategories } from './useProductCategories';
import ProductCategoryField from './ProductCategoryField';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUserStore } from '../../stores/userStore';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useTablePreferences } from '../../hooks/useTablePreferences';
import { clientLogger } from '../../utils/logger';
import { showFormValidationError } from '../../utils/formValidation';
import { useUnsavedDialogGuard } from '../../hooks/useUnsavedDialogGuard';
import { useProductSupplierOptions } from './useProductSupplierOptions';
import './ProductsWorkspace.css';


const CategoryManager = lazyWithRetry(() => import('../Categories'), '../Categories');

type ProductFormValues = Partial<ProductRecord> & {
  costPrice?: number | '';
  salePrice?: number | '';
};

const statusOptions = [
  { label: '启用', value: 1 },
  { label: '禁用', value: 0 },
];

const unitOptions = [
  '个', '件', '箱', '盒', '包', '套', '台', '瓶', '本', '支',
  '卷', '桶', '把', '条', '双', '对', '副', '份', '片', '粒',
  '袋', '根', '张', '辆', '架', '部', '顶', '尊', '组', '排',
  '克', '千克', '公斤', '吨', '米', '厘米', '平方米', '升', '毫升',
  '小时', '天', '月', '年', '次'
];

const Products: React.FC<{ openCategoryManager?: boolean }> = ({ openCategoryManager = false }) => {
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(openCategoryManager);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ProductRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const { defaultPageSize, stickyHeader, rememberPageSize } = useTablePreferences('products');
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<number | undefined>(undefined);
  const { Text } = Typography;
  const latestRequest = useLatestRequest();


  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const categoryOptions = useProductCategories();
  const [form] = Form.useForm<ProductFormValues>();
  const editorGuard = useUnsavedDialogGuard(() => setModalOpen(false));
  const invalidFocusRef = useRef<{ name: Parameters<typeof form.scrollToField>[0]; session: number } | null>(null);
  const { enableStockWarning } = useSettingsStore();
  const { hasPermission } = useUserStore();
  const canCreateProduct = hasPermission('products:create');
  const canEditProduct = hasPermission('products:edit');
  const canDeleteProduct = hasPermission('products:delete');
  const canViewSuppliers = hasPermission('suppliers:view');
  const supplierOptions = useProductSupplierOptions(canViewSuppliers);

  useLayoutEffect(() => {
    if (editorGuard.saving || !modalOpen || !invalidFocusRef.current) return;
    const target = invalidFocusRef.current;
    invalidFocusRef.current = null;
    // DOM 已提交解除禁用的状态后再聚焦，不能用下一帧猜测提交时机。
    if (editorGuard.isCurrent(target.session)) form.scrollToField(target.name, { block: 'center', focus: true });
  }, [editorGuard, form, modalOpen]);

  // 获取商品列表
  const fetchData = useCallback(async (overrides?: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    statusFilter?: number | null;
  }) => {
    const nextPage = overrides?.page ?? page;
    const nextPageSize = overrides?.pageSize ?? pageSize;
    const nextKeyword = overrides?.keyword ?? keyword;
    const nextStatusFilter = overrides && 'statusFilter' in overrides
      ? overrides.statusFilter
      : statusFilter;

    setLoading(true);
    const result = await latestRequest.run(
      async () => {
        const params: NonNullable<Parameters<typeof productService.getProducts>[0]> = {
          page: nextPage,
          pageSize: nextPageSize,
        };
        if (nextKeyword) params.keyword = nextKeyword;
        if (nextStatusFilter !== undefined && nextStatusFilter !== null) params.status = nextStatusFilter;

        return productService.getProducts(params);
      },
      (res) => {
        if (res.success && res.data) {
          setData(res.data.list);
          setTotal(res.data.total);
        }
      },
      (_error) => {
        clientLogger.error('获取商品列表失败:', _error);
        message.error('获取商品列表失败，请稍后重试');
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [keyword, latestRequest, page, pageSize, statusFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);


  // 搜索处理
  const handleSearch = () => {
    setPage(1);
    fetchData({ page: 1 });
  };

  const handleRefresh = () => {
    fetchData();
    supplierOptions.reload();
  };

  // 重置搜索
  const handleReset = () => {
    setKeyword('');
    setStatusFilter(undefined);

    setPage(1);
    fetchData({ page: 1, keyword: '', statusFilter: null });
  };

  const moreActions: MenuProps['items'] = [
    {
      key: 'refresh',
      icon: <ReloadOutlined />,
      label: '刷新数据',
    },
    {
      key: 'reset',
      icon: <FilterOutlined />,
      label: '重置筛选',
    },
  ];

  const handleMoreActionClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'refresh') {
      handleRefresh();
      return;
    }
    if (key === 'reset') {
      handleReset();
    }
  };



  // 新增商品
  const handleAdd = () => {
    editorGuard.reset();
    setEditingId(null);
    form.resetFields();

    setModalOpen(true);
  };

  // 编辑商品
  const handleEdit = (record: ProductRecord) => {
    editorGuard.reset();
    setEditingId(record.id);
    form.setFieldsValue({
      ...record,
      categoryId: record.categoryId || undefined,
      supplierId: record.supplierId || undefined,
    });
    setModalOpen(true);
  };

  // 删除商品
  const handleDelete = (id: number) => {
    Modal.confirm({
      title: '确认删除',
      icon: <ExclamationCircleOutlined />,
      content: '确定要删除该商品吗？删除后无法恢复。',
      okType: 'danger',
      onOk: async () => {
        try {
          const res = await productService.deleteProduct(id);
          if (res.success) {
            message.success('删除成功');
            fetchData();
          }
        } catch (_error) {
          message.error('删除失败');
        }
      },
    });
  };

  // 提交表单
  const handleSubmit = async () => {
    const session = editorGuard.beginSubmit();
    if (session === null) return;
    try {
      const values = await form.validateFields();
      if (!editorGuard.isCurrent(session)) return;
      const payload: ProductFormValues = { ...values };

      // 如果未填写价格，默认为 0
      if (payload.costPrice === undefined || payload.costPrice === null) {
        payload.costPrice = 0;
      }
      if (payload.salePrice === undefined || payload.salePrice === null) {
        payload.salePrice = 0;
      }

      const res = editingId
        ? await productService.updateProduct(editingId, payload)
        : await productService.createProduct(payload);

      if (!editorGuard.isCurrent(session)) return;
      if (res.success) {
        message.success(editingId ? '更新成功' : '创建成功');
        editorGuard.reset();
        setModalOpen(false);
        fetchData();
      } else {
        message.error(res.message || '操作失败');
      }
    } catch (_error) {
      if (!editorGuard.isCurrent(session)) return;
      const invalidField = form.getFieldsError().find((field) => field.errors.length > 0);
      if (invalidField) {
        invalidFocusRef.current = { name: invalidField.name, session };
      } else {
        clientLogger.error('提交失败:', _error);
      }
      showFormValidationError(_error, '保存失败，请稍后重试');
    } finally {
      editorGuard.endSubmit(session);
    }
  };

  // 表格列配置
  const columns: ColumnsType<ProductRecord> = [
    {
      title: '商品编码',
      dataIndex: 'code',
      width: 112,
    },
    {
      title: '商品名称',
      dataIndex: 'name',
      width: 180,
      ellipsis: true,
    },
    {
      title: '分类',
      dataIndex: ['category', 'name'],
      width: 96,
      render: (text: string) => text || '-',
    },
    {
      title: '规格',
      dataIndex: 'spec',
      width: 90,
      render: (text: string) => text || '-',
    },
    {
      title: '单位',
      dataIndex: 'unit',
      width: 72,
      align: 'center',
    },
    {
      title: '成本价',
      dataIndex: 'costPrice',
      width: 96,
      align: 'right',
      render: (v?: number) => (
        <Text className="products-price products-price-cost">
          ¥{Number(v || 0).toFixed(2)}
        </Text>
      ),
    },
    {
      title: '销售价',
      dataIndex: 'salePrice',
      width: 96,
      align: 'right',
      render: (v?: number) => (
        <Text strong className="products-price">
          ¥{Number(v || 0).toFixed(2)}
        </Text>
      ),
    },

    {
      title: '库存',
      dataIndex: 'stockQty',
      width: 72,
      align: 'center',
      render: (qty: number | undefined, record: ProductRecord) => {
        const stockQty = qty || 0;
        const minStock = record.minStock || 0;
        const isLow = enableStockWarning && stockQty <= minStock;
        return (
          <Tooltip title={isLow ? `低于预警库存 (${minStock})` : ''}>
            <Badge
              count={isLow ? <ExclamationCircleOutlined style={{ color: '#f5222d' }} /> : 0}
              offset={[10, 0]}
            >
              <span style={{ color: isLow ? '#f5222d' : 'inherit' }}>{stockQty}</span>
            </Badge>
          </Tooltip>
        );
      },
    },
    {
      title: '预警库存',
      dataIndex: 'minStock',
      width: 88,
      align: 'center',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 88,
      align: 'center',
      render: (status: number) => (
        <Tag color={status === 1 ? 'success' : 'default'}>
          {status === 1 ? '启用' : '禁用'}
        </Tag>
      ),
    },
    {
      title: '操作',
      width: 88,
      render: (_value: unknown, record: ProductRecord) => (
        <Space size={4}>
          {canEditProduct && (
            <Tooltip title="编辑">
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                aria-label={`编辑商品 ${record.name}`}
                onClick={() => handleEdit(record)}
              />
            </Tooltip>
          )}
          {canDeleteProduct && (
            <Tooltip title="删除">
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                aria-label={`删除商品 ${record.name}`}
                onClick={() => handleDelete(record.id)}
              />
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  return (
    <PageReveal className="management-workspace products-workspace">
      <header className="management-page-heading products-heading">
        <div><h1>商品管理</h1><p>维护商品资料、价格与规格，查看库存预警。</p></div>
        <Space>{hasPermission('categories:view') && <Button onClick={() => setCategoryManagerOpen(true)}>分类管理</Button>}{canCreateProduct && <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增商品</Button>}</Space>
      </header>
      {editorGuard.confirmationContext}
      <Row gutter={0} className="management-metrics products-summary">
        <Col xs={24} sm={8}><ManagementMetricCard title="商品总数" value={total} suffix="种" icon={<ShoppingOutlined />} tone="primary" note="当前筛选范围" /></Col>
        <Col xs={24} sm={8}><ManagementMetricCard title="库存预警商品" value={data.filter((i) => (i.stockQty || 0) <= (i.minStock || 0)).length} suffix={` / ${total}`} icon={<AlertOutlined />} tone="warning" note="当前页预警数量" /></Col>
        <Col xs={24} sm={8}><ManagementMetricCard title="库存货值（估算）" value={data.reduce((acc, cur) => acc + ((cur.costPrice || 0) * (cur.stockQty || 0)), 0)} prefix="¥" precision={2} icon={<AccountBookOutlined />} tone="primary" note="当前页商品" /></Col>
      </Row>
      <div className="products-register">
        <section className="management-filter-panel products-filters" aria-label="商品筛选与操作">
          <div className="management-filter-row">
            <Input className="management-keyword" aria-label="搜索商品名称或编码" placeholder="搜索商品名称/编码" value={keyword} onChange={(e) => setKeyword(e.target.value)} onPressEnter={handleSearch} allowClear prefix={<SearchOutlined />} />
            <Select className="management-status-filter" aria-label="商品状态" placeholder="全部状态" value={statusFilter} onChange={setStatusFilter} allowClear options={statusOptions} suffixIcon={<FilterOutlined />} />
            <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
            <Button icon={<ReloadOutlined />} onClick={handleRefresh}>刷新</Button>
            <Dropdown trigger={['click']} placement="bottomRight" menu={{ items: moreActions, onClick: handleMoreActionClick }}>
              <Button icon={<EllipsisOutlined />}>更多操作</Button>
            </Dropdown>
          </div>
        </section>
        <ManagementTable heading="商品清单" count={total}
              columns={columns}
              dataSource={data}
              rowKey="id"
              loading={loading}
              scroll={{ x: 'max-content' }}
              sticky={stickyHeader}
              pagination={{
                current: page,
                pageSize,
                total,
                showSizeChanger: true,
                showQuickJumper: true,
                showTotal: (t) => `共 ${t} 条记录`,
                onChange: (p, ps) => {
                  setPage(p);
                  setPageSize(ps);
                    rememberPageSize(ps);
                },
              }}
              rowClassName="align-middle"
        />
      </div>

      <Modal title="商品分类管理" open={categoryManagerOpen && hasPermission('categories:view')} width={1100} destroyOnClose
        onCancel={() => { setCategoryManagerOpen(false); categoryOptions.reload(); void fetchData(); }}
        footer={<Button onClick={() => { setCategoryManagerOpen(false); categoryOptions.reload(); void fetchData(); }}>完成分类管理</Button>}>
        <React.Suspense fallback={<span role="status">正在加载分类管理</span>}><CategoryManager /></React.Suspense>
      </Modal>

      {/* 商品表单弹窗 */}
      <Modal
        title={editingId ? '编辑商品' : '新增商品'}
        rootClassName="products-editor"
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={editorGuard.requestClose}
        confirmLoading={editorGuard.saving}
        cancelButtonProps={{ disabled: editorGuard.saving }}
        keyboard={!editorGuard.saving}
        closable={!editorGuard.saving}
        maskClosable={false}
        width={760}
        destroyOnClose
      >
        <Form form={form} layout="vertical" disabled={editorGuard.saving} onValuesChange={editorGuard.markDirty} initialValues={{ status: 1, minStock: 0, minOrderQty: 0, packageMultiple: 1 }}>
          <section className="products-form-section" aria-label="基本资料">
            <h2>基本资料</h2>
            <Row gutter={16}>
              {editingId ? (
                <Col span={12}>
                  <Form.Item
                    name="code"
                    label="商品编码"
                  >
                    <Input disabled placeholder="系统自动生成" />
                  </Form.Item>
                </Col>
              ) : (
                <Col span={12}>
                  <Form.Item label="商品编码">
                    <Input disabled value="系统自动生成" placeholder="系统自动生成" />
                  </Form.Item>
                </Col>
              )}
              <Col span={12}>
                <Form.Item
                  name="name"
                  label="商品名称"
                  rules={[{ required: true, message: '请输入商品名称' }]}
                >
                  <Input placeholder="请输入商品名称" />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  name="categoryId"
                  label="商品分类"
                  rules={[{ required: true, message: '请选择商品分类' }]}
                >
                  <ProductCategoryField categories={categoryOptions.categories} loading={categoryOptions.loading} error={categoryOptions.error}
                    disabled={editorGuard.saving} canCreate={hasPermission('categories:create')} onReload={categoryOptions.reload} onCreated={categoryOptions.mergeCreated} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="unit" label="单位">
                  <Select
                    placeholder="选择单位"
                    allowClear
                    showSearch
                    options={unitOptions.map((u) => ({ label: u, value: u }))}
                  />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={16}>
              <Col span={24}>
                <Form.Item name="spec" label="规格">
                  <Input placeholder="如：500ml" />
                </Form.Item>
              </Col>
            </Row>

          </section>
          <section className="products-form-section" aria-label="价格与库存">
            <h2>价格与库存</h2>
            <Row gutter={16}>
              <Col span={8}>
                <Form.Item
                  name="costPrice"
                  label="成本价"
                >
                  <InputNumber
                    min={0}
                    precision={2}
                    style={{ width: '100%' }}
                    prefix="¥"
                    placeholder="0.00"
                  />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item
                  name="salePrice"
                  label="销售价"
                >
                  <InputNumber
                    min={0}
                    precision={2}
                    style={{ width: '100%' }}
                    prefix="¥"
                    placeholder="0.00"
                  />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="minStock" label="预警库存">
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item label="快捷预警库存设置" className="products-stock-presets">
              <Space wrap>
                {[5, 10, 20, 50, 100].map((num) => (
                  <Button
                    key={num}
                    size="small"
                    onClick={() => { form.setFieldsValue({ minStock: num }); editorGuard.markDirty(); }}
                  >
                    {num}
                  </Button>
                ))}
              </Space>
            </Form.Item>
          </section>
          <section className="products-form-section" aria-label="采购与其他">
            <h2>采购与其他</h2>
            <Row gutter={16}>
              <Col span={8}>
                <Form.Item name="purchaseLeadDays" label="采购周期(天)">
                  <InputNumber min={1} style={{ width: '100%' }} placeholder="如 7" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="minOrderQty" label="最小起订量">
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="packageMultiple" label="包装倍数">
                  <InputNumber min={1} style={{ width: '100%' }} placeholder="1" />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={16}>
              <Col span={8}>
                <Form.Item name="status" label="状态">
                  <Select options={statusOptions} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="supplierId" label="默认供应商"
                  extra={!canViewSuppliers
                    ? '无供应商查看权限，保留当前默认供应商'
                    : supplierOptions.loading ? <span role="status">供应商选项加载中</span> : undefined}
                >
                  <Select
                    placeholder="选择默认供应商"
                    loading={supplierOptions.loading}
                    disabled={!canViewSuppliers || supplierOptions.loading || supplierOptions.error || editorGuard.saving}
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    options={supplierOptions.suppliers.map((s) => ({ label: s.name, value: s.id }))}
                  />
                </Form.Item>
                {canViewSuppliers && supplierOptions.error && (
                  <Alert type="error" showIcon message="供应商选项加载失败，请重试"
                    action={<Button size="small" onClick={supplierOptions.reload} disabled={editorGuard.saving}>重试供应商</Button>}
                  />
                )}
              </Col>
              <Col span={8}>
                <Form.Item name="remark" label="备注">
                  <Input placeholder="商品备注信息" />
                </Form.Item>
              </Col>
            </Row>

          </section>
        </Form>
      </Modal>
    </PageReveal>
  );
};

export default Products;
