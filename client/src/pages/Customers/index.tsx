import React, { useEffect, useState, useCallback } from 'react';
import {
  Button,
  Space,
  Input,
  InputNumber,
  Drawer,
  Form,
  Select,
  message,
  Tag,
  App,
  Row,
  Col,
  Tooltip,
} from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  UserOutlined,
  TeamOutlined,
  CheckCircleOutlined,
  StopOutlined,
  MinusCircleOutlined,
  DollarOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { customerService, type Customer } from '../../services/customers';
import CustomerPriceDrawer from './CustomerPriceDrawer';
import { useUserStore } from '../../stores/userStore';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useTablePreferences } from '../../hooks/useTablePreferences';
import { clientLogger } from '../../utils/logger';
import { getRequestErrorMessage } from '../../utils/requestError';
import { showFormValidationError } from '../../utils/formValidation';
import { useUnsavedDialogGuard } from '../../hooks/useUnsavedDialogGuard';
import { ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import './Customers.css';

const statusOptions = [
  { label: '启用', value: 1 },
  { label: '禁用', value: 0 },
];

const paymentMethodOptions = [
  { label: '对公转账收款', value: 'corporate_transfer' },
  { label: '私人账户收款', value: 'private_account' },
  { label: '扫码收款', value: 'qr_code' },
];

const Customers: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const { defaultPageSize, stickyHeader, rememberPageSize } = useTablePreferences('customers');
  const [query, setQuery] = useState<{ page: number; pageSize: number; keyword: string; status?: number }>({
    page: 1, pageSize: defaultPageSize, keyword: '',
  });
  const { page, pageSize, status: statusFilter } = query;
  const [keyword, setKeyword] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form] = Form.useForm<Customer>();
  const editorGuard = useUnsavedDialogGuard(() => setModalOpen(false));
  const { modal } = App.useApp();
  const [priceDrawerOpen, setPriceDrawerOpen] = useState(false);
  const [priceCustomer, setPriceCustomer] = useState<{ id: number; name: string } | null>(null);
  const { hasPermission } = useUserStore();
  const canCreateCustomer = hasPermission('customers:create');
  const canEditCustomer = hasPermission('customers:edit');
  const canDeleteCustomer = hasPermission('customers:delete');
  const latestRequest = useLatestRequest();
  const updateQuery = useCallback((nextQuery: React.SetStateAction<typeof query>) => {
    latestRequest.invalidate();
    setQuery(nextQuery);
  }, [latestRequest]);

  // 获取客户列表
  const fetchData = useCallback(async () => {
    setLoading(true);
    const result = await latestRequest.run(
      () => customerService.getCustomers(query, { silentError: true }),
      (res) => {
        if (res.success && res.data) {
          setData(res.data.list);
          setTotal(res.data.total);
        } else if (!res.success) {
          message.error(res.message || '获取客户列表失败');
        }
      },
      (error) => {
        clientLogger.error('获取客户列表失败:', error);
        message.error(getRequestErrorMessage(error, '获取客户列表失败'));
      },
    );
    if (result.isLatest) {
      setLoading(false);
    }
  }, [latestRequest, query]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 搜索处理
  const handleSearch = () => {
    updateQuery((current) => ({ ...current, page: 1, keyword }));
  };

  // 重置搜索
  const handleReset = () => {
    setKeyword('');
    updateQuery((current) => ({ page: 1, pageSize: current.pageSize, keyword: '' }));
  };

  // 新增客户
  const handleAdd = () => {
    editorGuard.reset();
    setEditingId(null);
    form.resetFields();
    form.setFieldsValue({ status: 1 });
    setModalOpen(true);
  };

  // 编辑客户
  const handleEdit = async (record: Customer) => {
    const session = editorGuard.reset();
    setEditingId(record.id);
    setModalOpen(true);
    form.resetFields(); // 先重置表单，防止显示上一个客户的数据

    // 显示加载状态（如果需要可以加一个 loading state 给 Drawer 或者 Form）
    try {
      // 获取完整详情（包含地址）
      const res = await customerService.getCustomerById(record.id);
      if (!editorGuard.isCurrent(session)) return;
      if (res.success && res.data) {
        // Ensure addresses is usually an array, default to empty if null/undefined
        const formData: Customer = {
          ...res.data,
          addresses: res.data.addresses || []
        };
        form.setFieldsValue(formData);
      } else {
        message.error('获取客户详情失败');
        form.setFieldsValue(record); // 降级：使用列表数据
      }
    } catch (error) {
      if (!editorGuard.isCurrent(session)) return;
      clientLogger.error('获取详情失败', error);
      message.error('获取客户详情失败');
      form.setFieldsValue(record); // 降级
    }
  };

  // 打开专属价格管理
  const handleOpenPriceDrawer = (record: Customer) => {
    setPriceCustomer({ id: record.id, name: record.shortName || record.name });
    setPriceDrawerOpen(true);
  };

  // 删除客户
  const handleDelete = (id: number) => {
    modal.confirm({
      title: '确认删除',
      content: '确定要删除该客户吗？删除后无法恢复。',
      okType: 'danger',
      onOk: async () => {
        try {
          const res = await customerService.deleteCustomer(id);
          if (res.success) {
            message.success('删除成功');
            updateQuery((current) => ({ ...current }));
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
      if (editingId) {
        const res = await customerService.updateCustomer(editingId, values);
        if (!editorGuard.isCurrent(session)) return;
        if (res.success) {
          message.success('更新成功');
          editorGuard.reset();
          setModalOpen(false);
          updateQuery((current) => ({ ...current }));
        } else {
          message.error(res.message || '更新失败');
        }
      } else {
        const res = await customerService.createCustomer(values);
        if (!editorGuard.isCurrent(session)) return;
        if (res.success) {
          message.success('创建成功');
          editorGuard.reset();
          setModalOpen(false);
          updateQuery((current) => ({ ...current }));
        } else {
          message.error(res.message || '创建失败');
        }
      }
    } catch (error) {
      if (!editorGuard.isCurrent(session)) return;
      clientLogger.error('提交失败:', error);
      showFormValidationError(error, '保存失败，请稍后重试');
    } finally {
      editorGuard.endSubmit(session);
    }
  };

  // 活跃和禁用数量沿用当前页数据口径。
  const activeCustomers = data.filter(c => c.status === 1).length;
  const inactiveCustomers = data.filter((customer) => customer.status !== 1).length;

  // 表格列配置
  const columns: ColumnsType<Customer> = [
    {
      title: '编码',
      dataIndex: 'code',
      width: 96,
      render: (text) => <span style={{ fontWeight: 500 }}>{text}</span>,
    },
    {
      title: '名称',
      dataIndex: 'name',
      width: 180,
      ellipsis: true,
      render: (text, record) => (
        <Space>
          <div className="customers-avatar" aria-hidden="true">
            {(record.shortName || record.name).charAt(0)}
          </div>
          <Tooltip title={record.name}>
            <span style={{ fontWeight: 500 }}>{record.shortName || record.name}</span>
          </Tooltip>
        </Space>
      )
    },
    {
      title: '联系人',
      dataIndex: 'contact',
      width: 88,
      ellipsis: true,
      render: (text) => text || '-',
    },
    {
      title: '电话',
      dataIndex: 'phone',
      width: 120,
      ellipsis: true,
      render: (text) => text || '-',
    },
    {
      title: '地址',
      dataIndex: 'address',
      width: 192,
      ellipsis: true,
      render: (text: string) => text || '-',
    },
    {
      title: '账期',
      dataIndex: 'creditPeriod',
      width: 88,
      align: 'center',
      render: (v: number) => (
        v ? <Tag color="blue">{v}天</Tag> : <Tag color="default">现结</Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      align: 'center',
      render: (status: number) => (
        <Tag
          className={`pill-badge ${status === 1 ? 'pill-badge-success' : 'pill-badge-error'}`}
          icon={status === 1 ? <CheckCircleOutlined /> : <StopOutlined />}
        >
          {status === 1 ? '启用' : '禁用'}
        </Tag>
      ),
    },
    {
      title: '操作',
      width: 300,
      render: (_value: unknown, record) => (
        <Space wrap size={[6, 8]} style={{ maxWidth: '100%' }}>
          {hasPermission('customers:price') && (
            <Button
              type="text"
              size="small"
              icon={<DollarOutlined />}
              onClick={() => handleOpenPriceDrawer(record)}
            >
              专属价格
            </Button>
          )}
          {canEditCustomer && (
            <Tooltip title="编辑">
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                aria-label={`编辑客户 ${record.shortName || record.name}`}
                style={{ color: 'var(--refined-accent)' }}
                onClick={() => handleEdit(record)}
              />
            </Tooltip>
          )}
          {canDeleteCustomer && (
            <Tooltip title="删除">
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                aria-label={`删除客户 ${record.shortName || record.name}`}
                onClick={() => handleDelete(record.id)}
              />
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="customers-page">
      {editorGuard.confirmationContext}
      <header className="management-page-heading customers-heading">
        <div>
          <h1>客户管理</h1>
          <p>集中维护客户资料、状态与专属价格入口，方便跟单、回款和关系维护协同推进。</p>
        </div>
        {canCreateCustomer && <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增客户</Button>}
      </header>
      <section className="customers-summary" aria-label="客户概况">
        <div className="customers-metric refined-summary-stat" data-summary-tone="info"><span className="refined-summary-label"><TeamOutlined />客户总数</span><strong className="refined-summary-value">{total}</strong></div>
        <div className="customers-metric refined-summary-stat" data-summary-tone="success"><span className="refined-summary-label"><UserOutlined />当前页活跃</span><strong className="refined-summary-value">{activeCustomers}</strong></div>
        <div className="customers-metric refined-summary-stat" data-summary-tone="neutral"><span className="refined-summary-label"><StopOutlined />当前页禁用</span><strong className="refined-summary-value">{inactiveCustomers}</strong></div>
        <div className="customers-metric customers-metric-access refined-summary-stat" data-summary-tone="neutral"><span className="refined-summary-label"><DollarOutlined />专属价格</span><strong className="refined-summary-value">{hasPermission('customers:price') ? '已开放' : '未授权'}</strong></div>
      </section>
      <div className="customers-register">
        <section className="customers-filters" aria-label="客户筛选">
          <Input prefix={<SearchOutlined />} aria-label="搜索客户" placeholder="搜索客户名称/编码" value={keyword} onChange={(e) => setKeyword(e.target.value)} onPressEnter={handleSearch} className="customers-keyword" allowClear />
          <Select aria-label="客户状态" placeholder="客户状态" value={statusFilter} onChange={(status) => updateQuery((current) => ({ ...current, page: 1, status }))} className="customers-status-filter" allowClear options={statusOptions} />
          <Button icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
        </section>
        <ManagementTable
              heading="客户清单与维护入口"
              count={total}
              columns={columns}
              dataSource={data}
              rowKey="id"
              loading={loading}
              tableLayout="fixed"
              scroll={{ x: 1160 }}
              sticky={stickyHeader}
              rowClassName={(record) => `status-indicator-row ${record.status === 1 ? 'status-success' : 'status-warning'}`}
              pagination={{
                current: page,
                pageSize,
                total,
                showSizeChanger: true,
                showQuickJumper: true,
                showTotal: (t) => `共 ${t} 条记录`,
                onChange: (p, ps) => {
                  updateQuery((current) => ({ ...current, page: p, pageSize: ps }));
                  rememberPageSize(ps);
                },
              }}
            />
      </div>

      {/* 客户资料编辑 */}
      <Drawer
        rootClassName="customers-editor"
        title={editingId ? '编辑客户' : '新增客户'}
        open={modalOpen}
        onClose={editorGuard.requestClose}
        keyboard={!editorGuard.saving}
        closable={!editorGuard.saving}
        width={720}
        destroyOnClose
        maskClosable={false}
        extra={
          <Space>
            <Button onClick={editorGuard.requestClose} disabled={editorGuard.saving}>取消</Button>
            <Button type="primary" onClick={handleSubmit} loading={editorGuard.saving}>
              保存
            </Button>
          </Space>
        }
      >
        <Form form={form} layout="vertical" disabled={editorGuard.saving} onValuesChange={editorGuard.markDirty} initialValues={{ status: 1 }}>
          <Row gutter={16}>
            <Col span={6}>
              <Form.Item name="code" label="编码">
                <Input
                  placeholder={editingId ? "请输入客户编码" : "系统自动生成"}
                  disabled={!editingId}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="name"
                label="名称"
                rules={[{ required: true, message: '请输入客户名称' }]}
              >
                <Input placeholder="请输入客户名称" />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="shortName" label="简称">
                <Input placeholder="客户简称" />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="status" label="状态">
                <Select options={statusOptions} />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="contact" label="联系人">
                <Input placeholder="请输入联系人" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="phone" label="电话">
                <Input placeholder="请输入联系电话" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="creditPeriod"
                label="账期（天）"
                tooltip="客户的应收账期，0表示现结"
              >
                <InputNumber
                  min={0}
                  max={365}
                  placeholder="账期"
                  style={{ width: '100%' }}
                  addonAfter="天"
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={24}>
              <Form.Item name="address" label="注册地址">
                <Input placeholder="请输入注册地址" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={24}>
              <div style={{ marginBottom: 16, fontWeight: 500 }}>其他收货地址</div>
              <Form.List name="addresses">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map(({ key, name, ...restField }) => (
                      <div key={key} className="customers-address-row">
                        <Space align="baseline" className="customers-address-fields">
                          <Form.Item
                            {...restField}
                            name={[name, 'branchName']}
                            style={{ width: 120, marginBottom: 0 }}
                          >
                            <Input aria-label="分公司或部门" placeholder="分公司/部门" />
                          </Form.Item>
                          <Form.Item
                            {...restField}
                            name={[name, 'address']}
                            rules={[{ required: true, message: '请输入地址' }]}
                            style={{ width: 260, marginBottom: 0 }}
                          >
                            <Input aria-label="收货地址" placeholder="收货地址" />
                          </Form.Item>
                          <Form.Item
                            {...restField}
                            name={[name, 'contactPerson']}
                            style={{ width: 100, marginBottom: 0 }}
                          >
                            <Input aria-label="收货联系人" placeholder="联系人" />
                          </Form.Item>
                          <Form.Item
                            {...restField}
                            name={[name, 'contactPhone']}
                            style={{ width: 120, marginBottom: 0 }}
                          >
                            <Input aria-label="收货联系电话" placeholder="联系电话" />
                          </Form.Item>
                          <Button type="text" danger aria-label={`删除收货地址 ${name + 1}`} icon={<MinusCircleOutlined />} onClick={() => remove(name)} />
                        </Space>
                      </div>
                    ))}
                    <Form.Item>
                      <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />}>
                        添加收货地址
                      </Button>
                    </Form.Item>
                  </>
                )}
              </Form.List>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="paymentMethod" label="默认收款方式">
                <Select
                  placeholder="请选择收款方式"
                  options={paymentMethodOptions}
                  allowClear
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={24}>
              <Form.Item name="remark" label="备注">
                <Input.TextArea rows={3} placeholder="备注信息" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Drawer>

      {/* 客户专属价格管理 */}
      <CustomerPriceDrawer
        open={priceDrawerOpen}
        customerId={priceCustomer?.id || null}
        customerName={priceCustomer?.name || ''}
        onClose={() => setPriceDrawerOpen(false)}
      />

    </div>
  );
};

export default Customers;
