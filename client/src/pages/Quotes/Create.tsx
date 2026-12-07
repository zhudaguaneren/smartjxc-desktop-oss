import { useFinishWorkspacePage, useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Card, Form, TreeSelect, Table, InputNumber, Button, Space, message, Modal, Row, Col, Input, Typography, Tooltip, Tag, Statistic } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useParams, useSearchParams } from 'react-router-dom';
import { DeleteOutlined, UserOutlined, PlusOutlined, ClearOutlined, SaveOutlined, SendOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import {
  quoteService,
  type QuoteItem,
  type QuoteMutationPayload,
  type QuoteOrder,
} from '../../services/quotes';
import { customerService, type Customer } from '../../services/customers';
import { productService, type Product } from '../../services/products';
import SearchSelect, { type SearchSelectOption } from '../../components/SearchSelect/index';
import QuickQuantity from '../../components/QuickQuantity';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  resolveQuoteValidDaysDefault,
  shouldInitializeQuoteValidDays,
} from './quoteValidDays';
import { resolveQuoteContactFields, resolveQuoteItemFields } from './quoteDisplay';
import { clientLogger } from '../../utils/logger';
import './Quotes.css';

const { Text } = Typography;

interface ProductItem {
  productId: number;
  name: string;
  code: string;
  spec?: string;
  price: number;
  quantity: number;
  unit: string;
  stockQty?: number;
  remark?: string;
}

type QuoteSearchProduct = Product;
type QuoteSearchOption = SearchSelectOption<QuoteSearchProduct>;
type QuoteSubmitStatus = NonNullable<QuoteMutationPayload['status']>;

const toQuoteItemPrice = (product: QuoteSearchProduct) =>
  Number(product.effectivePrice ?? product.salePrice ?? product.price ?? 0);

const mapProductToItem = (product: QuoteSearchProduct): ProductItem => ({
  productId: product.id,
  name: product.name,
  code: product.code,
  spec: product.spec,
  price: toQuoteItemPrice(product),
  quantity: 1,
  unit: product.unit ?? '',
  stockQty: product.stockQty,
});

const mapQuoteItemToProductItem = (item: QuoteItem): ProductItem => {
  const fields = resolveQuoteItemFields(item);
  return {
    productId: item.productId,
    name: fields.productName ?? '',
    code: fields.productCode ?? '',
    spec: fields.productSpec,
    price: Number(item.price),
    quantity: item.quantity,
    unit: fields.unit ?? '',
    remark: item.remark,
  };
};

const QuoteCreate: React.FC = () => {
  const finishPage = useFinishWorkspacePage();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const isEdit = !!id;
  const acceptsBookmarkPrefill = searchParams.get('from') !== 'ai-quote-assistant';
  const routeCustomerId = acceptsBookmarkPrefill ? Number(searchParams.get('customerId') || 0) : 0;
  const routeRemark = acceptsBookmarkPrefill ? searchParams.get('remark') || '' : '';
  const defaultValidDaysAppliedRef = useRef(false);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<ProductItem[]>([]);
  const [customerId, setCustomerId] = useState<number>();
  const [contactPerson, setContactPerson] = useState<string>('');
  const [contactPhone, setContactPhone] = useState<string>('');
  const [validDays, setValidDays] = useState<number | null>(null);
  const [remark, setRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasEdits, setHasEdits] = useState(false);
  const [showPriceErrors, setShowPriceErrors] = useState(false);
  const submittingRef = useRef(false);
  const priceCellsRef = useRef(new Map<number, HTMLDivElement>());
  const [modal, contextHolder] = Modal.useModal();
  const { cancelPage } = useWorkspaceUnsavedChanges(hasEdits || (!isEdit && (
    customerId !== undefined || items.length > 0 || contactPerson !== '' || contactPhone !== '' || remark !== ''
  )));

  const [quoteDate, setQuoteDate] = useState<dayjs.Dayjs>(dayjs());
  const { quoteValidDays } = useSettingsStore();

  // 加载客户列表
  useEffect(() => {
    let active = true;

    const loadCustomers = async () => {
      try {
        const res = await customerService.getAllCustomers();
        if (active && res.success && res.data) {
          setCustomers(res.data);
        }
      } catch {
        try {
          const fallbackRes = await customerService.getCustomers({ pageSize: 1000 });
          if (active && fallbackRes.success) {
            setCustomers(fallbackRes.data?.list || []);
          }
        } catch (error) {
          clientLogger.error('加载客户列表失败:', error);
        }
      }
    };

    void loadCustomers();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isEdit || !routeCustomerId) {
      return;
    }

    setCustomerId(routeCustomerId);
  }, [isEdit, routeCustomerId]);

  useEffect(() => {
    if (isEdit || !routeRemark || remark) {
      return;
    }

    setRemark(routeRemark);
  }, [isEdit, remark, routeRemark]);

  useEffect(() => {
    if (!shouldInitializeQuoteValidDays({
      isEdit,
      hasAppliedDefault: defaultValidDaysAppliedRef.current,
      validDays,
    })) {
      return;
    }

    const nextValidDays = resolveQuoteValidDaysDefault(quoteValidDays);
    if (nextValidDays !== null) {
      setValidDays(nextValidDays);
    }

    defaultValidDaysAppliedRef.current = true;
  }, [isEdit, quoteValidDays, validDays]);

  // 加载编辑数据
  useEffect(() => {
    if (isEdit && id) {
      setLoading(true);
      quoteService.getQuoteById(Number(id))
        .then((res) => {
          if (!res.success || !res.data) {
            throw new Error('报价单不存在');
          }

          const quote: QuoteOrder = res.data;
          const contact = resolveQuoteContactFields(quote);
          setCustomerId(quote.customerId);
          setContactPerson(contact.contactPerson ?? '');
          setContactPhone(contact.contactPhone ?? '');

          const createdAt = dayjs(quote.createdAt);
          setQuoteDate(createdAt);

          if (quote.validUntil) {
            const validDate = dayjs(quote.validUntil);
            const days = validDate.diff(createdAt, 'day');
            setValidDays(days > 0 ? days : null);
          }
          setRemark(quote.remark || '');
          setItems((quote.items || []).map(mapQuoteItemToProductItem));
        })
        .catch(() => {
          message.error('获取报价单失败');
          finishPage('/quotes');
        })
        .finally(() => {
          setLoading(false);
        });
    }
  }, [id, isEdit, finishPage]);

  // 商品搜索选项获取
  const fetchProductOptions = async (
    keyword: string,
  ): Promise<QuoteSearchOption[]> => {
    const res = await productService.searchProducts({ keyword });
    if (res.success && res.data) {
      return res.data.map((product) => ({
        label: (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{product.name} <Text type="secondary">({product.code})</Text></span>
            <Space size="small">
              <Tag>{product.spec || '-'}</Tag>
              <Tag color="blue">售价: ¥{toQuoteItemPrice(product).toFixed(2)}</Tag>
              <Tag color={(product.stockQty ?? 0) > 0 ? 'green' : 'red'}>
                库存: {product.stockQty ?? 0}
              </Tag>
            </Space>
          </div>
        ),
        value: product.id,
        data: product,
      }));
    }
    return [];
  };

  // 处理商品选择
  const handleProductSelect = (
    _value: number | string | undefined,
    option: QuoteSearchOption | null,
  ) => {
    const product = option?.data;
    if (product) {
      setHasEdits(true);
      if (items.find((item) => item.productId === product.id)) {
        const newItems = items.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        );
        setItems(newItems);
        message.info('该商品已在列表中，数量+1');
        return;
      }

      setItems([...items, mapProductToItem(product)]);
    }
  };

  // 更新商品项
  const updateItem = <K extends 'price' | 'quantity' | 'remark'>(
    index: number,
    field: K,
    value: ProductItem[K],
  ) => {
    setHasEdits(true);
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    setItems(newItems);
  };

  // 移除商品
  const removeItem = (index: number) => {
    setHasEdits(true);
    setItems(items.filter((_, i) => i !== index));
  };

  // 清空商品列表
  const clearItems = () => {
    if (items.length > 0) {
      modal.confirm({
        title: '清空商品列表',
        content: `确定清空当前 ${items.length} 种商品及已填写的报价吗？`,
        okText: '确认清空',
        cancelText: '继续编辑',
        okButtonProps: { danger: true },
        onOk: () => {
          setHasEdits(true);
          setItems([]);
          message.info('已清空商品列表');
        },
      });
    }
  };

  // 监听客户变化，自动填充联系人信息
  useEffect(() => {
    if (customerId && !isEdit) {
      const customer = customers.find(c => c.id === customerId);
      if (customer) {
        setContactPerson(customer.contactPerson || customer.contact || '');
        setContactPhone(customer.phone || '');
      }
    }
  }, [customerId, customers, isEdit]);

  // 提交报价单
  const handleSubmit = async (status: QuoteSubmitStatus) => {
    if (submittingRef.current) return;
    if (!customerId) {
      message.error('请选择客户');
      return;
    }
    if (items.length === 0) {
      message.error('请添加商品');
      return;
    }

    // 标记并定位第一个无效报价，长商品列表不再依赖临时消息寻找错误。
    const zeroPrice = items.find(item => !Number.isFinite(item.price) || item.price <= 0);
    if (zeroPrice) {
      setShowPriceErrors(true);
      const cell = priceCellsRef.current.get(zeroPrice.productId);
      cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      cell?.querySelector('input')?.focus({ preventScroll: true });
      message.error(`请修正商品"${zeroPrice.name}"的报价单价`);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const validUntilDate = validDays ? quoteDate.add(validDays, 'day').format('YYYY-MM-DD') : undefined;

      const data: QuoteMutationPayload = {
        customerId,
        contactPerson,
        contactPhone,
        validUntil: validUntilDate,
        remark,
        status,
        items: items.map(item => ({
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
          remark: item.remark,
        })),
      };

      let res;
      if (isEdit) {
        res = await quoteService.updateQuote(Number(id), data);
      } else {
        res = await quoteService.createQuote(data);
      }

      if (res.success) {
        message.success(isEdit
          ? (status === 'sent' ? '报价单已更新并发送' : '报价单已更新')
          : (status === 'sent' ? '报价单已创建并发送' : '报价单已保存为草稿')
        );
        finishPage('/quotes');
      }
    } catch (_error) {
      clientLogger.error('保存报价单失败:', _error);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // 表格列定义
  const columns: ColumnsType<ProductItem> = [
    {
      title: '序号',
      width: 60,
      render: (_value: unknown, _record: ProductItem, index: number) => index + 1
    },
    {
      title: '商品编码',
      dataIndex: 'code',
      width: 100,
      render: (code: string) => <Text code>{code}</Text>
    },
    {
      title: '商品名称',
      dataIndex: 'name',
      width: 180,
      render: (name: string, record: ProductItem) => (
        <Space direction="vertical" size={0}>
          <Text strong>{name}</Text>
          {record.stockQty !== undefined && (
            <Text type={record.stockQty > 0 ? 'secondary' : 'danger'} style={{ fontSize: 12 }}>
              当前库存: {record.stockQty} {record.unit}
            </Text>
          )}
        </Space>
      )
    },
    {
      title: '商品规格',
      dataIndex: 'spec',
      width: 120,
      render: (spec: string) => spec || '-'
    },
    {
      title: '单位',
      dataIndex: 'unit',
      width: 60,
      align: 'center' as const
    },
    {
      title: '报价单价',
      dataIndex: 'price',
      width: 120,
      render: (_value: number, record: ProductItem, index: number) => {
        const invalid = showPriceErrors && (!Number.isFinite(record.price) || record.price <= 0);
        return (
          <div ref={(node) => {
            if (node) priceCellsRef.current.set(record.productId, node);
            else priceCellsRef.current.delete(record.productId);
          }}>
            <InputNumber
              aria-label={`${record.name} 报价单价`}
              aria-invalid={invalid}
              aria-describedby={invalid ? `quote-price-error-${record.productId}` : undefined}
              status={invalid ? 'error' : undefined}
              disabled={submitting}
              prefix="¥"
              value={record.price}
              onChange={(value) => updateItem(index, 'price', value ?? 0)}
              min={0}
              step={0.01}
              style={{ width: '100%' }}
              precision={2}
            />
            {invalid && <Text id={`quote-price-error-${record.productId}`} type="danger">单价必须大于 0</Text>}
          </div>
        );
      }
    },
    {
      title: '数量',
      dataIndex: 'quantity',
      width: 180,
      render: (_value: number, record: ProductItem, index: number) => (
        <QuickQuantity
          value={record.quantity}
          disabled={submitting}
          onChange={(v) => updateItem(index, 'quantity', v)}
          min={1}
          presets={[1, 5, 10, 20, 50, 100]}
          showPresets={true}
        />
      )
    },
    {
      title: '金额',
      width: 100,
      render: (_value: unknown, record: ProductItem) => (
        <Text strong className="quote-line-amount">
          ¥{(record.price * record.quantity).toFixed(2)}
        </Text>
      )
    },
    {
      title: '操作',
      width: 60,
      align: 'center' as const,
      render: (_value: unknown, _record: ProductItem, index: number) => (
        <Tooltip title="删除">
          <Button
            type="text"
            danger
            disabled={submitting}
            icon={<DeleteOutlined />}
            onClick={() => removeItem(index)}
          />
        </Tooltip>
      )
    },
  ];

  // 计算汇总数据
  const summary = useMemo(() => {
    const totalAmount = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);
    const totalItems = items.length;
    return { totalAmount, totalQty, totalItems };
  }, [items]);

  return (
    <Card className="order-create-page quote-create-page"
      title={
        <div className="quote-create-heading">
          <h1>{isEdit ? '编辑报价单' : '新增报价单'}</h1>
          <p>完善客户与商品信息，保存草稿或提交报价。</p>
        </div>
      }
      bordered={false}
      loading={loading}
    >
      {contextHolder}
      {/* 基本信息 */}
      <Form className="quote-create-information" layout="vertical" disabled={submitting}>
        <h2>基本信息</h2>
        <Row gutter={24}>
          <Col xs={24} md={12} xl={8}>
            <Form.Item
              label={<><UserOutlined /> 客户</>}
              tooltip="选择客户后创建报价单"
              required
            >
              <TreeSelect
                placeholder="请选择客户"
                value={customerId}
                onChange={(value) => { setHasEdits(true); setCustomerId(typeof value === 'number' ? value : undefined); }}
                treeDataSimpleMode={{ id: 'id', pId: 'parentId' }}
                treeData={customers.map(c => ({
                  id: c.id,
                  pId: c.parentId,
                  value: c.id,
                  title: `${c.shortName || c.name} ${c.code ? `(${c.code})` : ''}`,
                }))}
                showSearch
                treeNodeFilterProp="title"
                style={{ width: '100%' }}
                allowClear
                dropdownStyle={{ maxHeight: 400, overflow: 'auto' }}
                treeDefaultExpandAll
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12} xl={8}>
            <Form.Item label="联系人">
              <Input
                value={contactPerson}
                maxLength={50}
                onChange={e => { setHasEdits(true); setContactPerson(e.target.value); }}
                placeholder="联系人姓名"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12} xl={8}>
            <Form.Item
              label={<><PlusOutlined /> 添加商品</>}
              tooltip="输入商品名称、编码或拼音搜索"
            >
              <SearchSelect<QuoteSearchProduct>
                placeholder="输入商品名称/编码/拼音搜索"
                fetchOptions={fetchProductOptions}
                fetchOnEmptySearch
                onChange={handleProductSelect}
                value={null}
                size="middle"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12} xl={8}>
            <Form.Item label="联系电话">
              <Input
                value={contactPhone}
                maxLength={20}
                onChange={e => { setHasEdits(true); setContactPhone(e.target.value); }}
                placeholder="联系电话"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12} xl={8}>
            <Form.Item label="有效期">
              <Space.Compact style={{ width: '100%' }}>
                <InputNumber
                  value={validDays}
                  onChange={(value) => { setHasEdits(true); setValidDays(value); }}
                  min={1}
                  max={365}
                  placeholder="天数"
                  style={{ width: '50%' }}
                  addonAfter="天"
                />
                <Input
                  value={validDays ? quoteDate.add(validDays, 'day').format('YYYY-MM-DD') : ''}
                  readOnly
                  placeholder="有效期至"
                  style={{ width: '50%', backgroundColor: 'var(--management-surface-bg, #fafafa)' }}
                />
              </Space.Compact>
            </Form.Item>
          </Col>
          <Col xs={24} md={12} xl={8}>
            <Form.Item label="备注">
              <Input.TextArea
                value={remark}
                onChange={e => { setHasEdits(true); setRemark(e.target.value); }}
                placeholder="报价备注（选填）"
                rows={1}
              />
            </Form.Item>
          </Col>
        </Row>
      </Form>

      <section className="quote-create-lines" aria-label="报价商品">
        <h2>商品明细</h2>

        {/* 汇总信息 */}
        <Row className="order-create-summary quote-create-summary" gutter={[24, 16]}>
          <Col xs={12} sm={6} xl={4}>
            <Statistic
              title="商品种类"
              value={summary.totalItems}
              suffix="种"
            />
          </Col>
          <Col xs={12} sm={6} xl={4}>
            <Statistic
              title="商品数量"
              value={summary.totalQty}
              suffix="件"
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <Statistic
              title="合计金额"
              value={summary.totalAmount}
              prefix="¥"
              precision={2}
            />
          </Col>
          <Col xs={24} xl={10} style={{ textAlign: 'right', paddingTop: 16 }}>
            <Button
              icon={<ClearOutlined />}
              onClick={clearItems}
              disabled={submitting || items.length === 0}
            >
              清空列表
            </Button>
          </Col>
        </Row>

        {/* 商品列表 */}
        <Table
          columns={columns}
          dataSource={items}
          rowKey="productId"
          pagination={false}
          size="middle"
          locale={{ emptyText: '请添加商品' }}
          scroll={{ x: 'max-content', y: 400 }}
        />

      </section>

      {/* 操作按钮 */}
      <div className="quote-create-footer">
        <Space className="order-create-actions" size="large" wrap>
          <Button size="large" disabled={submitting} onClick={() => cancelPage('/quotes')}>
            取消
          </Button>
          <Button
            size="large"
            icon={<SaveOutlined />}
            onClick={() => handleSubmit('draft')}
            loading={submitting}
            disabled={!customerId || items.length === 0}
          >
            保存草稿
          </Button>
          <Button
            type="primary"
            size="large"
            icon={<SendOutlined />}
            onClick={() => handleSubmit('sent')}
            loading={submitting}
            disabled={!customerId || items.length === 0}
          >
            提交报价单 (¥{summary.totalAmount.toFixed(2)})
          </Button>
        </Space>
      </div>
    </Card>
  );
};

export default QuoteCreate;
