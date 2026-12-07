import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Table, Button, Space, Card, Tag, Input, Select, Row, Col, Typography, Statistic, message, Modal, Form, InputNumber, Radio, DatePicker, Descriptions } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import Decimal from 'decimal.js';
import {
  SearchOutlined,
  ReloadOutlined,
  PlusOutlined,
  EyeOutlined,
  DeleteOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import {
  stockService,
  type CreateStockAdjustPayload,
  type StockAdjust as StockAdjustRecord,
} from '../../services/stocks';
import type { Product } from '../../services/products';
import StockAdjustProductSelect from './StockAdjustProductSelect';
import { STOCK_ADJUST_STATUS_CONFIG, STOCK_ADJUST_TYPE_CONFIG } from '../../constants/order-status';
import { clientLogger } from '../../utils/logger';
import { showFormValidationError } from '../../utils/formValidation';

const { Text } = Typography;
const { RangePicker } = DatePicker;
const { TextArea: _TextArea } = Input;

export type AdjustItemDraft = { product?: Product; adjustQty: number; reason?: string };
type AdjustItemField = 'product' | 'adjustQty' | 'reason';
export type StockAdjustFormValues = { type: string; remark?: string };

// 调整类型配置
const adjustTypeConfig = STOCK_ADJUST_TYPE_CONFIG;

// 状态配置
const statusConfig = STOCK_ADJUST_STATUS_CONFIG;

// 快捷日期范围
const datePresets = [
  { label: '今天', value: [dayjs().startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '近7天', value: [dayjs().subtract(7, 'day').startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '近30天', value: [dayjs().subtract(30, 'day').startOf('day'), dayjs().endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs] },
  { label: '本月', value: [dayjs().startOf('month'), dayjs().endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs] },
];

const toSignedAdjustQty = (type: string, adjustQty: number) =>
  type === 'profit' ? Math.abs(adjustQty) : -Math.abs(adjustQty);

export const buildCreateAdjustPayload = (
  values: StockAdjustFormValues,
  adjustItems: AdjustItemDraft[],
): CreateStockAdjustPayload => ({
  type: values.type,
  remark: values.remark?.trim() || undefined,
  items: adjustItems.map((item) => ({
    productId: item.product!.id,
    adjustQty: toSignedAdjustQty(values.type, item.adjustQty),
    reason: item.reason?.trim() || undefined,
  })),
});

const StockAdjust: React.FC = () => {
  const _navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<StockAdjustRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // 筛选条件
  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>();
  const [statusFilter, setStatusFilter] = useState<string>();
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null);

  // 弹窗状态
  const [createVisible, setCreateVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const submitPending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [detailVisible, setDetailVisible] = useState(false);
  const [currentAdjust, setCurrentAdjust] = useState<StockAdjustRecord | null>(null);
  const [adjustItems, setAdjustItems] = useState<AdjustItemDraft[]>([]);

  const [form] = Form.useForm();
  const statusOptions = Object.entries(statusConfig)
    .filter(([value]) => value === 'confirmed')
    .map(([value, { text }]) => ({ label: text, value }));

  // 获取调整单列表
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params: {
        page: number;
        pageSize: number;
        keyword?: string;
        type?: string;
        status?: string;
        startDate?: string;
        endDate?: string;
      } = { page, pageSize };
      if (keyword) params.keyword = keyword;
      if (typeFilter) params.type = typeFilter;
      if (statusFilter) params.status = statusFilter;
      if (dateRange && dateRange[0]) params.startDate = dateRange[0].format('YYYY-MM-DD');
      if (dateRange && dateRange[1]) params.endDate = dateRange[1].format('YYYY-MM-DD');

      const res = await stockService.getAdjusts(params);
      if (res.success && res.data) {
        setData(res.data.list);
        setTotal(res.data.total);
      }
    } catch (_error) {
      clientLogger.error('获取调整单列表失败:', _error);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, keyword, typeFilter, statusFilter, dateRange]);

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
    setStatusFilter(undefined);
    setDateRange(null);
    setPage(1);
  };

  // 打开新建弹窗
  const handleCreate = () => {
    if (submitPending.current) return;
    form.resetFields();
    setAdjustItems([{ product: undefined, adjustQty: 0, reason: '' }]);
    setCreateVisible(true);
  };

  // 查看详情
  const handleViewDetail = async (record: StockAdjustRecord) => {
    try {
      const res = await stockService.getAdjustById(record.id);
      if (res.success && res.data) {
        setCurrentAdjust(res.data);
        setDetailVisible(true);
      }
    } catch (_error) {
      message.error('获取详情失败');
    }
  };

  // 添加商品行
  const handleAddItem = () => {
    setAdjustItems([...adjustItems, { product: undefined, adjustQty: 0, reason: '' }]);
  };

  // 删除商品行
  const handleRemoveItem = (index: number) => {
    const newItems = adjustItems.filter((_, i) => i !== index);
    setAdjustItems(newItems);
  };

  // 更新商品行
  const handleUpdateItem = <K extends AdjustItemField>(
    index: number,
    field: K,
    value: AdjustItemDraft[K],
  ) => {
    const newItems = [...adjustItems];
    newItems[index] = { ...newItems[index], [field]: value };
    setAdjustItems(newItems);
  };

  // 提交创建
  const handleSubmitCreate = async () => {
    if (submitPending.current) return;
    submitPending.current = true;
    setSaving(true);
    try {
      const values = await form.validateFields() as StockAdjustFormValues;
      if (!mounted.current) return;

      // 验证商品
      const validItems = adjustItems.filter(item => item.product && item.adjustQty !== 0);
      if (validItems.length === 0) {
        message.warning('请添加至少一个调整商品');
        return;
      }

      const res = await stockService.createAdjust(buildCreateAdjustPayload(values, validItems));
      if (!mounted.current) return;

      if (res.success) {
        message.success('创建成功并已生效');
        setCreateVisible(false);
        fetchData();
      } else message.error(res.message || '创建失败，请重试');
    } catch (error: unknown) {
      if (mounted.current) showFormValidationError(error, '创建失败，请重试');
    } finally {
      submitPending.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  // 表格列定义
  const columns: ColumnsType<StockAdjustRecord> = [
    {
      title: '调整单号',
      dataIndex: 'adjustNo',
      width: 150,
      render: (v: string, record: StockAdjustRecord) => (
        <Button type="link" onClick={() => handleViewDetail(record)} style={{ padding: 0 }}>
          {v}
        </Button>
      )
    },
    {
      title: '类型',
      dataIndex: 'type',
      width: 100,
      render: (type: string) => {
        const config = adjustTypeConfig[type] || { text: type, color: 'default' };
        return <Tag color={config.color}>{config.text}</Tag>;
      }
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (status: string) => {
        const config = statusConfig[status] || { text: status, color: 'default' };
        return <Tag color={config.color}>{config.text}</Tag>;
      }
    },
    {
      title: '调整数量',
      dataIndex: 'totalQty',
      width: 100,
      align: 'right' as const,
      render: (v: number, record: StockAdjustRecord) => (
        <Text style={{ color: record.type === 'profit' ? '#52c41a' : '#ff4d4f' }}>
          {record.type === 'profit' ? '+' : '-'}{Math.abs(v)}
        </Text>
      )
    },
    {
      title: '调整金额',
      dataIndex: 'totalAmount',
      width: 120,
      align: 'right' as const,
      render: (v: StockAdjustRecord['totalAmount'], record: StockAdjustRecord) => (
        v === null || v === undefined || record.amountStatus === 'unavailable' ?
        <Text type="secondary">历史成本未记录</Text> :
        <Text strong style={{ color: record.type === 'profit' ? '#52c41a' : '#ff4d4f' }}>
          {record.type === 'profit' ? '+' : '-'}¥{new Decimal(v).abs().toFixed(2)}
        </Text>
      )
    },
    {
      title: '备注',
      dataIndex: 'remark',
      ellipsis: true,
      render: (v: string) => v || '-'
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm')
    },
    {
      title: '操作',
      width: 120,
      fixed: 'right' as const,
      render: (_value: unknown, record: StockAdjustRecord) => (
        <Space>
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => handleViewDetail(record)}
          >
            详情
          </Button>
        </Space>
      ),
    },
  ];

  // 统计数据
  const profitCount = data.filter((d) => d.type === 'profit' && d.status === 'confirmed').length;
  const lossCount = data.filter((d) => d.type === 'loss' && d.status === 'confirmed').length;
  const damageCount = data.filter((d) => d.type === 'damage' && d.status === 'confirmed').length;
  const confirmedCount = data.filter((d) => d.status === 'confirmed').length;

  return (
    <>
      {/* 筛选区域 */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Row gutter={[16, 16]} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="搜索调整单号"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
                onPressEnter={handleSearch}
                style={{ width: 180 }}
                allowClear
                prefix={<SearchOutlined />}
              />
              <Select
                placeholder="调整类型"
                value={typeFilter}
                onChange={setTypeFilter}
                options={Object.entries(adjustTypeConfig).map(([value, { text }]) => ({ label: text, value }))}
                style={{ width: 120 }}
                allowClear
              />
              <Select
                placeholder="状态"
                value={statusFilter}
                onChange={setStatusFilter}
                options={statusOptions}
                style={{ width: 120 }}
                allowClear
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
              <Button icon={<PlusOutlined />} type="primary" onClick={handleCreate}>
                新建调整
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>

      {/* 统计卡片 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={5}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="info">
            <Statistic
              title={<span className="refined-summary-label">调整单总数</span>}
              value={total}
              valueRender={value => <span className="refined-summary-value">{value}</span>}
              suffix="单"
            />
          </Card>
        </Col>
        <Col span={5}>
          <Card
            size="small"
            className="refined-summary-stat"
            data-summary-tone="success"
            style={{
              cursor: 'pointer',
              border: statusFilter === 'confirmed' ? '1px solid #1890ff' : undefined,
            }}
            onClick={() => setStatusFilter(statusFilter === 'confirmed' ? undefined : 'confirmed')}
          >
            <Statistic
              title={<span className="refined-summary-label">已确认调整</span>}
              value={confirmedCount}
              suffix="单"
              valueStyle={{ color: '#52c41a' }}
            />
          </Card>
        </Col>
        <Col span={5}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="success" style={{ cursor: 'pointer' }} onClick={() => setTypeFilter('profit')}>
            <Statistic
              title={<span className="refined-summary-label">盘盈</span>}
              value={profitCount}
              suffix="单"
              valueStyle={{ color: '#52c41a' }}
            />
          </Card>
        </Col>
        <Col span={5}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="warning" style={{ cursor: 'pointer' }} onClick={() => setTypeFilter('loss')}>
            <Statistic
              title={<span className="refined-summary-label">盘亏</span>}
              value={lossCount}
              suffix="单"
              valueStyle={{ color: '#faad14' }}
            />
          </Card>
        </Col>
        <Col span={4}>
          <Card size="small" className="refined-summary-stat" data-summary-tone="danger" style={{ cursor: 'pointer' }} onClick={() => setTypeFilter('damage')}>
            <Statistic
              title={<span className="refined-summary-label">报损</span>}
              value={damageCount}
              suffix="单"
              valueStyle={{ color: '#ff4d4f' }}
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
        scroll={{ x: 1200 }}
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
      />

      {/* 新建调整弹窗 */}
      <Modal
        title="新建库存调整"
        open={createVisible}
        onOk={handleSubmitCreate}
        onCancel={() => { if (!submitPending.current) setCreateVisible(false); }}
        confirmLoading={saving}
        cancelButtonProps={{ disabled: saving }}
        closable={!saving}
        maskClosable={!saving}
        keyboard={!saving}
        width={900}
        okText="创建并生效"
      >
        <Form form={form} layout="vertical" disabled={saving}>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item
                name="type"
                label="调整类型"
                rules={[{ required: true, message: '请选择调整类型' }]}
              >
                <Radio.Group>
                  <Radio.Button value="profit">盘盈</Radio.Button>
                  <Radio.Button value="loss">盘亏</Radio.Button>
                  <Radio.Button value="damage">报损</Radio.Button>
                </Radio.Group>
              </Form.Item>
            </Col>
            <Col span={16}>
              <Form.Item name="remark" label="备注">
                <Input placeholder="请输入备注说明" />
              </Form.Item>
            </Col>
          </Row>
        </Form>

        <Card size="small" title="调整商品" extra={<Button type="link" onClick={handleAddItem} disabled={saving}>添加商品</Button>}>
          <Table
            dataSource={adjustItems}
            rowKey={(_, index) => index!}
            pagination={false}
            size="small"
            columns={[
              {
                title: '商品',
                width: 250,
                render: (_, record, index) => (
                  <StockAdjustProductSelect
                    disabled={saving}
                    label={`第 ${index + 1} 项商品`}
                    value={record.product}
                    onChange={product => handleUpdateItem(index, 'product', product)}
                    excludedIds={adjustItems.flatMap((item, i) => i !== index && item.product ? [item.product.id] : [])}
                  />
                )
              },
              {
                title: '当前库存',
                width: 100,
                align: 'center' as const,
                render: (_, record) => record.product?.stockQty ?? '-'
              },
              {
                title: '调整数量',
                width: 120,
                render: (_, record, index) => (
                  <InputNumber
                    disabled={saving}
                    aria-label={`第 ${index + 1} 项调整数量`}
                    value={record.adjustQty}
                    onChange={(val) => handleUpdateItem(index, 'adjustQty', val ?? 0)}
                    min={1}
                    style={{ width: '100%' }}
                  />
                )
              },
              {
                title: '调整原因',
                render: (_, record, index) => (
                  <Input
                    disabled={saving}
                    value={record.reason}
                    onChange={(e) => handleUpdateItem(index, 'reason', e.target.value)}
                    placeholder="调整原因"
                  />
                )
              },
              {
                title: '操作',
                width: 80,
                render: (_, __, index) => (
                  <Button
                    type="link"
                    danger
                    size="small"
                    icon={<DeleteOutlined />}
                    onClick={() => handleRemoveItem(index)}
                    disabled={saving || adjustItems.length <= 1}
                  />
                )
              }
            ]}
          />
        </Card>
      </Modal>

      {/* 详情弹窗 */}
      <Modal
        title="调整单详情"
        open={detailVisible}
        onCancel={() => setDetailVisible(false)}
        width={900}
        footer={null}
      >
        {currentAdjust && (
          <>
            <Descriptions column={3} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="调整单号">{currentAdjust.adjustNo}</Descriptions.Item>
              <Descriptions.Item label="类型">
                <Tag color={adjustTypeConfig[currentAdjust.type]?.color}>
                  {adjustTypeConfig[currentAdjust.type]?.text}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="状态">
                <Tag color={statusConfig[currentAdjust.status]?.color}>
                  {statusConfig[currentAdjust.status]?.text}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="调整数量">
                <Text style={{ color: currentAdjust.type === 'profit' ? '#52c41a' : '#ff4d4f' }}>
                  {currentAdjust.type === 'profit' ? '+' : '-'}{Math.abs(currentAdjust.totalQty ?? 0)}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="调整金额">
                {currentAdjust.totalAmount === null || currentAdjust.totalAmount === undefined || currentAdjust.amountStatus === 'unavailable' ?
                  <Text type="secondary">历史成本未记录</Text> :
                  <Text strong style={{ color: currentAdjust.type === 'profit' ? '#52c41a' : '#ff4d4f' }}>
                    {currentAdjust.type === 'profit' ? '+' : '-'}¥{new Decimal(currentAdjust.totalAmount).abs().toFixed(2)}
                  </Text>
                }
              </Descriptions.Item>
              <Descriptions.Item label="创建时间">
                {dayjs(currentAdjust.createdAt).format('YYYY-MM-DD HH:mm')}
              </Descriptions.Item>
              <Descriptions.Item label="备注" span={3}>
                {currentAdjust.remark || '-'}
              </Descriptions.Item>
            </Descriptions>

            <Table
              dataSource={currentAdjust.items}
              rowKey="id"
              pagination={false}
              size="small"
              columns={[
                { title: '商品编码', dataIndex: ['product', 'code'], width: 120 },
                { title: '商品名称', dataIndex: ['product', 'name'], ellipsis: true },
                { title: '单位', dataIndex: ['product', 'unit'], width: 80 },
                { title: '调整前', dataIndex: 'beforeQty', width: 100, align: 'right' as const },
                {
                  title: '调整数量',
                  dataIndex: 'adjustQty',
                  width: 100,
                  align: 'right' as const,
                  render: (v: number) => (
                    <Text style={{ color: v > 0 ? '#52c41a' : '#ff4d4f' }}>
                      {v > 0 ? '+' : ''}{v}
                    </Text>
                  )
                },
                { title: '调整后', dataIndex: 'afterQty', width: 100, align: 'right' as const },
                { title: '原因', dataIndex: 'reason', ellipsis: true, render: (v: string) => v || '-' }
              ]}
            />
          </>
        )}
      </Modal>
    </>
  );
};

export default StockAdjust;
