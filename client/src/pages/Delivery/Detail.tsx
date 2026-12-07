import { useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import React, { useState, useEffect, useContext, useLayoutEffect, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { WorkspacePageActiveContext } from '../../components/Layout/workspaceActivity';
import { Alert, Card, Descriptions, Table, Tag, Button, Space, message, Modal, Typography, Popconfirm, Input } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeftOutlined, CheckCircleOutlined, CloseCircleOutlined, PrinterOutlined } from '@ant-design/icons';
import { deliveryService, type DeliveryItem, type DeliveryOrder } from '../../services/deliveries';
import dayjs from 'dayjs';
import Decimal from 'decimal.js';
import { useSettingsStore } from '../../stores/settingsStore';
import PrintTemplate from '../../components/PrintTemplate';
import { useUserStore } from '../../stores/userStore';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import './DeliveryWorkspace.css';

const { Text } = Typography;
const { TextArea } = Input;

const statusConfig: Record<string, { text: string; color: string }> = {
  pending: { text: '待送货', color: 'processing' },
  delivered: { text: '已送达', color: 'success' },
  cancelled: { text: '已取消', color: 'default' },
};

const isValidDeliveryAmount = (amount: unknown): amount is number =>
  typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 && new Decimal(amount).decimalPlaces() <= 2;

const getDeliveryAmountError = (order: DeliveryOrder | null): string | undefined => {
  if (!order) return undefined;
  if (order.amountError !== undefined) return order.amountError || '无法分摊本批送货金额';
  if (!isValidDeliveryAmount(order.totalAmount) || order.items.some(item => !isValidDeliveryAmount(item.amount))) {
    return '送货金额数据缺失或无效，请刷新重试；若仍异常，请核对原销售单和分批送货记录';
  }
  const itemTotal = order.items.reduce((sum, item) => sum.plus(item.amount as number), new Decimal(0));
  return itemTotal.equals(order.totalAmount) ? undefined : '送货明细金额与合计不一致，请核对分批送货记录';
};

const DeliveryDetail: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<DeliveryOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [printLoading, setPrintLoading] = useState(false);
  const [printRefreshError, setPrintRefreshError] = useState<string>();
  const pageActive = useContext(WorkspacePageActiveContext);
  const printRequest = useLatestRequest();
  const detailRequest = useLatestRequest();
  const actionRequest = useLatestRequest();
  useWorkspaceUnsavedChanges(cancelModalVisible || confirmLoading);
  const { companyName, companyAddress, companyPhone, printFooter, printSettings } = useSettingsStore();
  const { hasPermission } = useUserStore();
  const canManageDelivery = hasPermission('sales:edit');
  const validationError = getDeliveryAmountError(data);
  const amountError = validationError || printRefreshError;

  useLayoutEffect(() => {
    setPrintLoading(false);
    return () => { printRequest.invalidate(); };
  }, [id, pageActive, printRequest]);

  useLayoutEffect(() => {
    setData(null);
    setLoading(false);
    setConfirmLoading(false);
    setCancelModalVisible(false);
    setCancelReason('');
    setPrintRefreshError(undefined);
    return () => {
      detailRequest.invalidate();
      actionRequest.invalidate();
    };
  }, [id, detailRequest, actionRequest]);

  const invalidatePrint = useCallback(() => {
    printRequest.invalidate();
    setPrintLoading(false);
  }, [printRequest]);

  const handlePrint = async () => {
    if (!pageActive || !data || loading || confirmLoading || printLoading || validationError) return;
    if (data?.status === 'cancelled') {
      message.error('该单据已作废，禁止打印');
      return;
    }
    detailRequest.invalidate();
    setLoading(false);
    setPrintLoading(true);
    const result = await printRequest.run(
      () => deliveryService.getDeliveryById(Number(id)),
      res => {
        if (!res.success || !res.data || Number(res.data.id) !== Number(id)) {
          throw new Error(res.message || '重新获取送货单失败');
        }
        const latest = res.data;
        flushSync(() => {
          setData(latest);
          setPrintRefreshError(undefined);
        });
        if (latest.status === 'cancelled') {
          message.error('该单据已作废，禁止打印');
          return;
        }
        if (!getDeliveryAmountError(latest)) window.print();
      },
      () => { setPrintRefreshError('打印前刷新送货金额失败，请重新点击打印重试'); },
    );
    if (result.isLatest) setPrintLoading(false);
  };
  const fetchData = useCallback(async () => {
    invalidatePrint();
    setLoading(true);
    const result = await detailRequest.run(
      () => deliveryService.getDeliveryById(Number(id)),
      res => {
        if (!res.success || !res.data || Number(res.data.id) !== Number(id)) {
          throw new Error(res.message || '获取送货单失败');
        }
        setData(res.data);
        setPrintRefreshError(undefined);
      },
      () => { setPrintRefreshError('获取送货单失败，请刷新重试'); },
    );
    if (result.isLatest) setLoading(false);
  }, [id, detailRequest, invalidatePrint]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const handleDeliver = async () => {
    if (confirmLoading) return;
    invalidatePrint();
    detailRequest.invalidate();
    setLoading(false);
    setConfirmLoading(true);
    const result = await actionRequest.run(
      () => deliveryService.confirmDelivery(Number(id)),
      res => {
        if (res.success) {
          message.success('送货单已确认送达');
          void fetchData();
        }
      },
    );
    if (result.isLatest) setConfirmLoading(false);
  };

  const handleCancel = async () => {
    if (confirmLoading) return;
    invalidatePrint();
    detailRequest.invalidate();
    setLoading(false);
    setConfirmLoading(true);
    const result = await actionRequest.run(
      () => deliveryService.cancelDelivery(Number(id), cancelReason),
      res => {
        if (res.success) {
          message.success('送货单已取消');
          setCancelModalVisible(false);
          setCancelReason('');
          void fetchData();
        }
      },
    );
    if (result.isLatest) setConfirmLoading(false);
  };

  if (!data) {
    return <Card loading={loading} />;
  }

  const statusInfo = statusConfig[data.status] || { text: data.status, color: 'default' };

  const columns: ColumnsType<DeliveryItem> = [
    { title: '商品编码', dataIndex: 'snapshot_product_code', width: 120, render: (value: string | undefined, item) => value ?? item.product?.code ?? '-' },
    { title: '商品名称', dataIndex: 'snapshot_product_name', render: (value: string | undefined, item) => value ?? item.product?.name ?? '-' },
    { title: '规格', dataIndex: 'snapshot_product_spec', width: 100, render: (value: string | undefined, item) => (value ?? item.product?.spec) || '-' },
    { title: '单位', dataIndex: 'snapshot_product_unit', width: 80, align: 'center' as const, render: (value: string | undefined, item) => value ?? item.product?.unit ?? '-' },
    { title: '单价', width: 100, align: 'right' as const, render: (_, item) => item.salesItem?.price !== null && item.salesItem?.price !== undefined ? `¥${Number(item.salesItem.price).toFixed(2)}` : '-' },
    { title: '送货数量', dataIndex: 'quantity', width: 100, align: 'center' as const, render: (v: number) => <Text strong>{v}</Text> },
    { title: '本批金额', dataIndex: 'amount', width: 120, align: 'right' as const, render: (value: number | null | undefined) => !amountError && isValidDeliveryAmount(value) ? `¥${value.toFixed(2)}` : '-' },
  ];

  return (
    <Card
      className="delivery-detail-page"
      title={
        <div className="delivery-page-title">
          <Button type="text" className="delivery-back" aria-label="返回上一页" icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)} />
          <div className="delivery-page-identity">
            <div className="delivery-title-row"><h1>送货单详情</h1><Tag color={statusInfo.color}>{statusInfo.text}</Tag></div>
            <p>{data.deliveryNo}</p>
          </div>
        </div>
      }
      extra={
        <Space wrap className="delivery-detail-actions">
          {canManageDelivery && data.status === 'pending' && (
            <>
              <Popconfirm
                title="确认送达"
                description="确认该送货单已送达？将扣减对应库存。"
                onConfirm={handleDeliver}
                okButtonProps={{ loading: confirmLoading }}
              >
                <Button type="primary" icon={<CheckCircleOutlined />}>
                  确认送达
                </Button>
              </Popconfirm>
              <Button icon={<CloseCircleOutlined />} onClick={() => setCancelModalVisible(true)}>
                取消送货单
              </Button>
            </>
          )}
          <Button icon={<PrinterOutlined />} onClick={handlePrint} loading={printLoading} disabled={Boolean(validationError) || printLoading || confirmLoading || loading}>
            打印
          </Button>
        </Space>
      }
      loading={loading}
    >
      {amountError && <Alert
        type="error"
        showIcon
        message="本批送货金额异常，暂不可打印"
        description={amountError}
      />}
      <section className="delivery-detail-information" aria-label="配送信息">
        <h2>配送信息</h2>
        <Descriptions layout="vertical" column={{ xs: 1, sm: 2, xl: 3 }}>
          <Descriptions.Item label="送货单号">{data.deliveryNo}</Descriptions.Item>
          <Descriptions.Item label="状态">
            <Tag color={statusInfo.color}>{statusInfo.text}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="关联销售单">
            <Button type="link" onClick={() => navigate(`/sales/${data.salesOrderId}`)}>
              {data.salesOrder?.orderNo}
            </Button>
          </Descriptions.Item>
          <Descriptions.Item label="客户">{data.salesOrder?.snapshot_customer_name ?? data.customer?.name ?? '-'}</Descriptions.Item>
          <Descriptions.Item label="送货地址" span="filled">{data.deliveryAddress || '-'}</Descriptions.Item>
          <Descriptions.Item label="联系人">{data.contactPerson || '-'}</Descriptions.Item>
          <Descriptions.Item label="联系电话">{data.contactPhone || '-'}</Descriptions.Item>
          <Descriptions.Item label="预计送货日期">
            {data.expectedDate ? dayjs(data.expectedDate).format('YYYY-MM-DD') : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="实际送货日期">
            {data.deliveryDate ? dayjs(data.deliveryDate).format('YYYY-MM-DD') : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="创建人">{data.creator?.realName || data.creator?.username || '-'}</Descriptions.Item>
          <Descriptions.Item label="创建时间">{dayjs(data.createdAt).format('YYYY-MM-DD HH:mm:ss')}</Descriptions.Item>
          <Descriptions.Item label="备注" span="filled">{data.remark || '-'}</Descriptions.Item>
        </Descriptions>
      </section>

      <section className="delivery-detail-items" aria-label="送货商品">
        <div className="delivery-section-heading"><h2>送货商品</h2><span>{data.items.length} 项商品</span></div>
        <Typography.Paragraph type="secondary">本批金额按原销售金额累计分摊，分币差额已计入。</Typography.Paragraph>
        <Table
          columns={columns}
          dataSource={data.items}
          rowKey="id"
          pagination={false}
          size="middle"
          scroll={{ x: 860 }}
          summary={() => {
            const totalQty = data.items.reduce((sum, item) => sum.plus(item.quantity), new Decimal(0)).toString();
            return (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={5}><Text strong>合计</Text></Table.Summary.Cell>
                  <Table.Summary.Cell index={5} align="center"><Text strong>{totalQty}</Text></Table.Summary.Cell>
                  <Table.Summary.Cell index={6} align="right"><Text strong>{!amountError && isValidDeliveryAmount(data.totalAmount) ? `¥${data.totalAmount.toFixed(2)}` : '-'}</Text></Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            );
          }}
        />
      </section>

      <Modal
        title="取消送货单"
        open={cancelModalVisible}
        onCancel={() => { setCancelModalVisible(false); setCancelReason(''); }}
        onOk={handleCancel}
        confirmLoading={confirmLoading}
        okText="确认取消"
        okButtonProps={{ danger: true }}
      >
        <TextArea
          placeholder="请输入取消原因（选填）"
          value={cancelReason}
          onChange={e => setCancelReason(e.target.value)}
          rows={3}
        />
      </Modal>

      {!amountError && <PrintTemplate
        orderType="delivery_note"
        orderNo={data.deliveryNo}
        status={data.status}
        createdAt={data.createdAt}
        deliveryDate={data.deliveryDate}
        partnerName={data.salesOrder?.snapshot_customer_name ?? data.customer?.name ?? '-'}
        partnerContact={data.contactPerson}
        partnerPhone={data.contactPhone}
        partnerAddress={data.deliveryAddress}
        items={data.items.map((item, index) => ({
          index: index + 1,
          code: item.snapshot_product_code ?? item.product?.code ?? '',
          name: item.snapshot_product_name ?? item.product?.name ?? '',
          spec: item.snapshot_product_spec ?? item.product?.spec ?? '',
          unit: item.snapshot_product_unit ?? item.product?.unit ?? '',
          price: Number(item.salesItem?.price) || 0,
          quantity: item.quantity,
          amount: item.amount as number,
        }))}
        creatorName={data.creator?.realName || data.creator?.username}
        totalAmount={data.totalAmount as number}
        paidAmount={0}
        remark={data.remark}
        companyName={companyName}
        companyAddress={companyAddress}
        companyPhone={companyPhone}
        printFooter={printSettings?.printFooterEnabled?.delivery ? printFooter : undefined}
        printSettings={printSettings}
      />}
    </Card>
  );
};

export default DeliveryDetail;
