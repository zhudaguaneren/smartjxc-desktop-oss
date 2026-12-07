import { useFinishWorkspacePage, useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import React, { useState, useEffect, useRef } from 'react';
import { Card, Form, Select, Table, InputNumber, Button, Space, message, Modal, Row, Col, Input, Typography, Alert, Spin } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftOutlined, SaveOutlined } from '@ant-design/icons';
import { deliveryService, matchDeliveryProgress, type DeliveryProgressItem } from '../../services/deliveries';
import { salesService, type SalesItem, type SalesOrder } from '../../services/sales';
import dayjs from 'dayjs';
import { clientLogger } from '../../utils/logger';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import './DeliveryWorkspace.css';

const { Text } = Typography;
const { TextArea } = Input;

type DeliveryDraftItem = { salesItemId: number; quantity: number };

type DeliverySource = {
  order: SalesOrder;
  progressByItemId: ReadonlyMap<number, DeliveryProgressItem>;
};

const deliverySourceStatuses = ['pending', 'partial'];

const DeliveryCreate: React.FC = () => {
  const finishPage = useFinishWorkspacePage();
  const [searchParams] = useSearchParams();
  const salesOrderIdFromUrl = searchParams.get('salesOrderId');

  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [selectedSalesOrderId, setSelectedSalesOrderId] = useState<number | undefined>(
    salesOrderIdFromUrl ? Number(salesOrderIdFromUrl) : undefined
  );
  const [source, setSource] = useState<DeliverySource | null>(null);
  const salesOrder = source?.order ?? null;
  const [deliveryItems, setDeliveryItems] = useState<DeliveryDraftItem[]>([]);
  const [expectedDate, setExpectedDate] = useState<string>(dayjs().format('YYYY-MM-DD'));
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [remark, setRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [sourceLoading, setSourceLoading] = useState(Boolean(selectedSalesOrderId));
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourceRetry, setSourceRetry] = useState(0);
  const [orderFieldsDirty, setOrderFieldsDirty] = useState(false);
  const [dateEdited, setDateEdited] = useState(false);
  const sourceRequest = useLatestRequest();
  const [modal, contextHolder] = Modal.useModal();
  const { cancelPage } = useWorkspaceUnsavedChanges(
    selectedSalesOrderId !== undefined || orderFieldsDirty || dateEdited || remark !== '',
  );

  // 加载可创建送货单的销售单列表
  useEffect(() => {
    const loadSalesOrders = async () => {
      try {
        const res = await salesService.getSalesOrders({
          pageSize: 100,
          needSplitDelivery: true,
          deliveryStatus: 'pending,partial',
        });

        if (res.success && res.data) {
          const sourceOrders = (res.data.list || []).filter(
            (order) =>
              order.needSplitDelivery === true &&
              deliverySourceStatuses.includes(String(order.deliveryStatus || '')),
          );
          setSalesOrders(sourceOrders);
        }
      } catch (error) {
        clientLogger.error('加载可送货销售单失败:', error);
      }
    };

    void loadSalesOrders();
  }, []);

  // 加载选中的销售单详情
  useEffect(() => {
    setSource(null);
    setDeliveryItems([]);
    setDeliveryAddress('');
    setContactPerson('');
    setContactPhone('');
    setSourceError(null);
    setSourceLoading(Boolean(selectedSalesOrderId));
    if (!selectedSalesOrderId) {
      return () => sourceRequest.invalidate();
    }

    const loadSalesOrder = async () => {
      const result = await sourceRequest.run(
        async () => {
          const [sale, delivery] = await Promise.all([
            salesService.getSalesOrderById(selectedSalesOrderId),
            deliveryService.getDeliveryProgress(selectedSalesOrderId),
          ]);
          const order = sale.data;
          if (!sale.success || !order) throw new Error(sale.message || '获取销售单失败');
          if (order.id !== selectedSalesOrderId) throw new Error('销售单信息不匹配，请重新加载');
          if (!order.needSplitDelivery) throw new Error('该销售单不是分批送货订单');
          const progress = delivery.data?.progress;
          if (!delivery.success || !Array.isArray(progress)) {
            throw new Error(delivery.message || '获取送货额度失败，请重试');
          }
          return { order, progressByItemId: matchDeliveryProgress(order.items, progress) };
        },
        ({ order, progressByItemId }) => {
          setSource({ order, progressByItemId });
          setDeliveryAddress(order.snapshot_customer_address || '');
          setContactPerson(order.snapshot_customer_contact || '');
          setContactPhone(order.snapshot_customer_phone || '');
          setDeliveryItems(order.items.map((item) => ({
            salesItemId: item.id,
            quantity: progressByItemId.get(item.id)?.availableQty ?? 0,
          })));
          setOrderFieldsDirty(false);
        },
        (error) => setSourceError(error instanceof Error ? error.message : '获取销售单失败，请重试'),
      );
      if (result.isLatest) setSourceLoading(false);
    };

    void loadSalesOrder();
    return () => sourceRequest.invalidate();
  }, [selectedSalesOrderId, sourceRequest, sourceRetry]);

  const handleSalesOrderChange = (nextId: number) => {
    if (nextId === selectedSalesOrderId || submittingRef.current) return;
    const applyChange = () => {
      // 选择器与明细同时失效，下一次请求完成前不能提交上一单的内容。
      sourceRequest.invalidate();
      setSource(null);
      setDeliveryItems([]);
      setSourceLoading(true);
      setOrderFieldsDirty(false);
      setSelectedSalesOrderId(nextId);
    };
    if (orderFieldsDirty) {
      modal.confirm({
        title: '切换销售单',
        content: '切换后将重置本次送货数量、地址和联系人，是否继续？',
        okText: '确认切换',
        cancelText: '继续编辑',
        onOk: applyChange,
      });
    } else applyChange();
  };

  const updateDeliveryQty = (salesItemId: number, quantity: number) => {
    setOrderFieldsDirty(true);
    setDeliveryItems(prev =>
      prev.map(item =>
        item.salesItemId === salesItemId ? { ...item, quantity } : item
      )
    );
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    if (!selectedSalesOrderId) {
      message.error('请选择销售单');
      return;
    }
    if (sourceLoading || sourceError || !source || source.order.id !== selectedSalesOrderId) {
      message.error('请等待当前销售单加载完成后再创建送货单');
      return;
    }

    const validItems = deliveryItems.filter(item => item.quantity > 0);
    if (validItems.length === 0) {
      message.error('请至少选择一个商品进行送货');
      return;
    }

    if (validItems.some(({ salesItemId, quantity }) =>
      !Number.isSafeInteger(quantity) ||
      quantity > (source.progressByItemId.get(salesItemId)?.availableQty ?? 0)
    )) {
      message.error('本次送货数量不能超过可创建数量');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await deliveryService.createDelivery({
        salesOrderId: selectedSalesOrderId,
        expectedDate,
        deliveryAddress,
        contactPerson,
        contactPhone,
        remark,
        items: validItems,
      });

      if (res.success && res.data) {
        message.success('送货单创建成功');
        finishPage(`/deliveries/${res.data.id}`);
      }
    } catch (_error) {
      clientLogger.error('创建送货单失败:', _error);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const columns: ColumnsType<SalesItem> = [
    {
      title: '商品编码',
      dataIndex: 'snapshot_product_code',
      width: 120,
    },
    {
      title: '商品名称',
      dataIndex: 'snapshot_product_name',
    },
    {
      title: '规格',
      dataIndex: 'snapshot_product_spec',
      width: 100,
      render: (v: string) => v || '-',
    },
    {
      title: '单位',
      dataIndex: 'snapshot_product_unit',
      width: 80,
      align: 'center' as const,
    },
    {
      title: '订单数量',
      dataIndex: 'quantity',
      width: 100,
      align: 'center' as const,
    },
    {
      title: '已到货',
      width: 100,
      align: 'center' as const,
      render: (_value: unknown, record) => (
        <Text type="success">{source?.progressByItemId.get(record.id)?.receivedQty ?? 0}</Text>
      ),
    },
    {
      title: '已送货',
      width: 100,
      align: 'center' as const,
      render: (_value: unknown, record) => source?.progressByItemId.get(record.id)?.deliveredQty ?? 0,
    },
    {
      title: '可创建数量',
      width: 100,
      align: 'center' as const,
      render: (_value: unknown, record) => {
        const available = source?.progressByItemId.get(record.id)?.availableQty ?? 0;
        return <Text type={available > 0 ? 'warning' : 'secondary'}>{available}</Text>;
      },
    },
    {
      title: '本次送货',
      width: 120,
      render: (_value: unknown, record) => {
        const available = source?.progressByItemId.get(record.id)?.availableQty ?? 0;
        const currentQty = deliveryItems.find(i => i.salesItemId === record.id)?.quantity ?? 0;
        return (
          <InputNumber
            min={0}
            max={available}
            value={currentQty}
            onChange={v => updateDeliveryQty(record.id, v ?? 0)}
            disabled={submitting || available <= 0}
            style={{ width: '100%' }}
          />
        );
      },
    },
  ];

  return (
    <Card
      className="delivery-create-page"
      title={
        <div className="delivery-page-title">
          <Button type="text" className="delivery-back" aria-label="返回送货列表" disabled={submitting} icon={<ArrowLeftOutlined />} onClick={() => cancelPage('/deliveries')} />
          <div className="delivery-page-identity"><h1>创建送货单</h1><p>选择销售单，填写配送信息与本次送货数量。</p></div>
        </div>
      }
    >
      {contextHolder}
      <Form layout="vertical" disabled={submitting}>
        <section className="delivery-create-source" aria-label="来源订单">
          <h2>来源订单</h2>
          <Row gutter={20}>
            <Col xs={24} md={16} xl={12}>
              <Form.Item label="选择销售单" required>
                <Select
                  placeholder="请选择分批送货的销售单"
                  value={selectedSalesOrderId}
                  onChange={handleSalesOrderChange}
                  showSearch
                  optionFilterProp="children"
                  style={{ width: '100%' }}
                >
                  {salesOrders.map(order => (
                    <Select.Option key={order.id} value={order.id}>
                      {order.orderNo} - {order.customer?.shortName || order.snapshot_customer_name || order.customer?.name}
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} md={8} xl={6}>
              <Form.Item label="预计送货日期">
                <Input
                  type="date"
                  value={expectedDate}
                  onChange={e => { setDateEdited(true); setExpectedDate(e.target.value); }}
                />
              </Form.Item>
            </Col>
          </Row>

          {sourceLoading && <div className="delivery-source-loading" role="status"><Spin size="small" /> 正在加载销售单及可送货商品…</div>}
          {sourceError && <Alert type="error" showIcon message={sourceError}
            action={<Button onClick={() => setSourceRetry(value => value + 1)}>重试</Button>} />}
        </section>
        {!sourceLoading && salesOrder?.id === selectedSalesOrderId && salesOrder && (
          <>
            <section className="delivery-create-destination" aria-label="配送信息">
              <h2>配送信息</h2>
              <Alert
                className="delivery-source-customer"
                message={`客户: ${salesOrder.customer?.shortName || salesOrder.snapshot_customer_name || salesOrder.customer?.name || '-'}`}
                type="info"
              />

              <Row gutter={20}>
                <Col xs={24} md={12}>
                  <Form.Item label="送货地址">
                    <Input
                      value={deliveryAddress}
                      onChange={e => { setOrderFieldsDirty(true); setDeliveryAddress(e.target.value); }}
                      placeholder="送货地址"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <Form.Item label="联系人">
                    <Input
                      value={contactPerson}
                      onChange={e => { setOrderFieldsDirty(true); setContactPerson(e.target.value); }}
                      placeholder="联系人"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <Form.Item label="联系电话">
                    <Input
                      value={contactPhone}
                      onChange={e => { setOrderFieldsDirty(true); setContactPhone(e.target.value); }}
                      placeholder="联系电话"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24}>
                  <Form.Item label="备注">
                    <TextArea
                      value={remark}
                      onChange={e => setRemark(e.target.value)}
                      placeholder="送货备注"
                      rows={2}
                    />
                  </Form.Item>
                </Col>
              </Row>
            </section>

            <section className="delivery-create-items" aria-label="本次送货商品">
              <h2>本次送货商品</h2>
              <Table
                columns={columns}
                dataSource={salesOrder.items}
                rowKey="id"
                pagination={false}
                size="middle"
                scroll={{ x: 'max-content' }}
              />
            </section>

            <div className="delivery-create-actions">
              <Space wrap>
                <Button disabled={submitting} onClick={() => cancelPage('/deliveries')}>取消</Button>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  onClick={handleSubmit}
                  loading={submitting}
                  disabled={sourceLoading || salesOrder.id !== selectedSalesOrderId || !deliveryItems.some(i => i.quantity > 0)}
                >
                  创建送货单
                </Button>
              </Space>
            </div>
          </>
        )}
      </Form>
    </Card>
  );
};

export default DeliveryCreate;
