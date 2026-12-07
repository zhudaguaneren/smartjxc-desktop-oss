import React, { useEffect, useState } from 'react';
import { calculateReturnedLineAmount } from './orderReturnAmounts';
import { Alert, Button, Empty, Progress, Space, Table, Tabs, Tag, Typography } from 'antd';
import { CarOutlined, HistoryOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useWorkspacePageActive } from '../../components/Layout/workspaceActivity';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { deliveryService, matchDeliveryProgress, type DeliveryProgressItem } from '../../services/deliveries';
import type { FinanceLog } from '../../services/finances';
import type { SalesItem, SalesOrder } from './salesDetailTypes';

const { Text } = Typography;

type SalesReturnSummary = {
  totalReturnedQty: number;
  totalReturnedAmount: number;
  hasReturned: boolean;
};

type SalesDetailTabsProps = {
  data: SalesOrder;
  financeLogs: FinanceLog[];
  salesReturnSummary: SalesReturnSummary;
  onCreateDelivery: () => void;
  onViewDeliveries: () => void;
};

type SalesDeliveryPanelProps = Pick<SalesDetailTabsProps, 'onCreateDelivery' | 'onViewDeliveries'> & {
  order: SalesOrder;
};

type DeliveryPanelResult = { order: SalesOrder; attempt: number } & (
  | { kind: 'ready'; rows: ReadonlyMap<number, DeliveryProgressItem> }
  | { kind: 'error'; message: string }
);

const SalesDeliveryPanel: React.FC<SalesDeliveryPanelProps> = ({ order, onCreateDelivery, onViewDeliveries }) => {
  const request = useLatestRequest(order.id);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<DeliveryPanelResult>();
  const current = result?.order === order && result.attempt === attempt ? result : undefined;
  const progress = current?.kind === 'ready' ? current.rows : undefined;
  const rows = (order.items ?? []).map((item) => {
    const projection = progress?.get(item.id);
    return {
      ...item,
      receivedQty: projection?.receivedQty ?? item.receivedQty ?? 0,
      deliveredQty: projection?.deliveredQty ?? item.deliveredQty ?? 0,
      remainingQty: projection?.remainingQty,
      reservedQty: projection?.reservedQty,
      availableQty: projection?.availableQty,
    };
  });
  const canCreate = rows.some((row) => (row.availableQty ?? 0) > 0);

  useEffect(() => {
    void request.run(
      async () => {
        const response = await deliveryService.getDeliveryProgress(order.id);
        const projection = response.data?.progress;
        if (!response.success || !Array.isArray(projection)) {
          throw new Error(response.message || '获取送货进度失败，请重试');
        }
        return matchDeliveryProgress(order.items ?? [], projection);
      },
      (matched) => setResult({ kind: 'ready', order, attempt, rows: matched }),
      (error) => setResult({
        kind: 'error',
        order,
        attempt,
        message: error instanceof Error ? error.message : '获取送货进度失败，请重试',
      }),
    );
    return () => request.invalidate();
  }, [attempt, order, request]);

  const renderQuantity = (quantity: number | undefined) => (
    <Text type={quantity !== undefined && quantity > 0 ? 'warning' : 'secondary'}>{quantity ?? '—'}</Text>
  );

  const renderObservedQuantity = (quantity: number) => (
    <Text type={quantity > 0 ? 'success' : 'secondary'}>{quantity}</Text>
  );

  return (
    <section aria-label="分批送货进度">
      <Alert
        message="分批送货订单"
        description={
          <Space direction="vertical">
            <Text>按可创建数量安排待送单，确认送达时核对实际库存。</Text>
            <Space wrap>
              <Text>送货进度：</Text>
              {rows.map((row) => (
                <Tag key={row.id}>
                  {row.snapshot_product_name || row.product?.name}: {row.deliveredQty}/{row.quantity}
                  {row.availableQty !== undefined && row.availableQty > 0 && (
                    <Text type="warning" style={{ marginLeft: 4 }}>(可创建: {row.availableQty})</Text>
                  )}
                </Tag>
              ))}
            </Space>
          </Space>
        }
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
      />
      {!current && <div role="status">正在加载送货进度…</div>}
      {current?.kind === 'error' && (
        <Alert
          type="error"
          message={current.message}
          action={<Button onClick={() => setAttempt((value) => value + 1)}>重试送货进度</Button>}
          showIcon
        />
      )}
      <Space wrap style={{ marginBottom: 16 }}>
        <Button type="primary" icon={<CarOutlined />} onClick={onCreateDelivery} disabled={!canCreate}>
          创建送货单
        </Button>
        <Button onClick={onViewDeliveries}>查看送货记录</Button>
      </Space>
      <Table<(typeof rows)[number]>
        scroll={{ x: 940 }}
        columns={[
          { title: '商品名称', dataIndex: 'snapshot_product_name', render: (v: string, item: SalesItem) => v || item.product?.name },
          { title: '订单数量', dataIndex: 'quantity', width: 100, align: 'center' },
          { title: '已到货', dataIndex: 'receivedQty', width: 100, align: 'center', render: renderObservedQuantity },
          { title: '已送货', dataIndex: 'deliveredQty', width: 100, align: 'center', render: renderObservedQuantity },
          { title: '待履约', dataIndex: 'remainingQty', width: 100, align: 'center', render: renderQuantity },
          { title: '待送占用', dataIndex: 'reservedQty', width: 100, align: 'center', render: renderQuantity },
          { title: '可创建数量', dataIndex: 'availableQty', width: 100, align: 'center', render: renderQuantity },
          {
            title: '进度',
            width: 150,
            render: (_value: unknown, row: (typeof rows)[number]) => (
              <Progress
                percent={row.quantity > 0 ? Math.round((row.deliveredQty / row.quantity) * 100) : 0}
                size="small"
                status={row.deliveredQty === row.quantity ? 'success' : 'active'}
              />
            ),
          },
        ]}
        dataSource={rows}
        rowKey="id"
        pagination={false}
        size="small"
      />
    </section>
  );
};

export const SalesDetailTabs: React.FC<SalesDetailTabsProps> = ({
  data,
  financeLogs,
  salesReturnSummary,
  onCreateDelivery,
  onViewDeliveries,
}) => {
  const [activeTab, setActiveTab] = useState('items');
  const pageActive = useWorkspacePageActive();
  const currentTab = activeTab === 'delivery' && !data.needSplitDelivery ? 'items' : activeTab;

  return (
<Tabs className="sales-detail-tabs" activeKey={currentTab} onChange={setActiveTab} items={[
    {
      key: 'items', label: <span>商品明细<Tag style={{ marginLeft: 8 }}>{data.items?.length || 0}</Tag></span>, children: (
        <Table className="sales-detail-items" scroll={{ x: 1120 }} columns={[
          { title: '序号', width: 60, align: 'center', render: (_value: unknown, _record: SalesItem, i: number) => <Text type="secondary">{i + 1}</Text> },
          { title: '商品编码', dataIndex: 'product', width: 140, render: (product: SalesItem['product'], record: SalesItem) => <Text className="sales-detail-product-code" type="secondary">{record.snapshot_product_code || product?.code}</Text> },
          { title: '商品名称', dataIndex: 'product', width: 220, render: (product: SalesItem['product'], record: SalesItem) => <Text strong>{record.snapshot_product_name || product?.name}</Text> },
          { title: '规格', dataIndex: 'product', width: 100, render: (product: SalesItem['product'], record: SalesItem) => record.snapshot_product_spec || product?.spec || '-' },
          { title: '单位', dataIndex: 'product', width: 80, align: 'center', render: (product: SalesItem['product'], record: SalesItem) => record.snapshot_product_unit || product?.unit },
          { title: '单价', dataIndex: 'price', width: 100, align: 'right', render: (v: number) => <Text>¥{Number(v).toFixed(2)}</Text> },
          {
            title: data.status === 'completed' || data.status === 'cancelled' ? '数量' : '数量 / 库存情况',
            dataIndex: 'quantity',
            width: data.status === 'completed' || data.status === 'cancelled' ? 80 : 180,
            align: data.status === 'completed' || data.status === 'cancelled' ? 'center' as const : undefined,
            render: (qty: number, record: SalesItem) => {
              // 已完成或已取消的订单，只显示数量，不显示库存状态
              if (data.status === 'completed' || data.status === 'cancelled') {
                return <Text strong>{qty}</Text>;
              }
              const stockQty = record.product?.stockQty || 0;
              if (stockQty >= qty) return <Space direction="vertical" size={0}><Text strong>{qty}</Text><Tag color="success">库存充足</Tag></Space>;
              const shortage = qty - stockQty;
              return (
                <Space direction="vertical" size={2} style={{ width: '100%' }}>
                  <div className="sales-detail-stock-row"><span>需求:</span><Text strong>{qty}</Text></div>
                  <div className="sales-detail-stock-row sales-detail-stock-shortage"><span>库存:</span><span>{stockQty}</span></div>
                  {shortage > 0 && (<div className="sales-detail-stock-row sales-detail-stock-shortage"><span>缺货:</span><strong>{shortage}</strong></div>)}
                </Space>
              );
            }
          },
          ...(salesReturnSummary.hasReturned ? [{
            title: '已退',
            dataIndex: 'returnedQty',
            width: 70,
            align: 'center' as const,
            render: (v: number) => {
              const returnedQty = v || 0;
              return returnedQty > 0 ? <Text type="warning">{returnedQty}</Text> : <Text type="secondary">0</Text>;
            }
          }] : []),
          {
            title: '金额',
            dataIndex: 'amount',
            width: 120,
            align: 'right' as const,
            render: (v: number, record: SalesItem) => {
              const returnedQty = record.returnedQty || 0;
              const returnedAmount = calculateReturnedLineAmount(record, returnedQty);
              return (
                <Space direction="vertical" size={0} align="end">
                  <Text strong>¥{Number(v).toFixed(2)}</Text>
                  {returnedAmount > 0 && <Text type="danger" style={{ fontSize: 12 }}>已退: ¥{returnedAmount.toFixed(2)}</Text>}
                </Space>
              );
            }
          },
          {
            title: '备注',
            dataIndex: 'item_remark',
            width: 160,
            render: (v: string) => <Text type="secondary">{v || '-'}</Text>
          },
        ]} dataSource={data.items} rowKey="id" pagination={false} size="middle"
          summary={() => {
            const totalQuantity = data.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
            return (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={6}><Text strong>合计</Text></Table.Summary.Cell>
                  <Table.Summary.Cell index={6} align="center"><Text strong>{totalQuantity}</Text></Table.Summary.Cell>
                  {salesReturnSummary.hasReturned && <Table.Summary.Cell index={7} align="center"><Text type="warning">{salesReturnSummary.totalReturnedQty}</Text></Table.Summary.Cell>}
                  <Table.Summary.Cell index={salesReturnSummary.hasReturned ? 8 : 7} align="right">
                    <Space direction="vertical" size={0} align="end">
                      <Text strong>¥{Number(data.totalAmount).toFixed(2)}</Text>
                      {salesReturnSummary.totalReturnedAmount > 0 && <Text type="warning" style={{ fontSize: 12 }}>已退: ¥{salesReturnSummary.totalReturnedAmount.toFixed(2)}</Text>}
                    </Space>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={salesReturnSummary.hasReturned ? 9 : 8} />
                </Table.Summary.Row>
              </Table.Summary>
            );
          }}
        />
      )
    },
    {
      key: 'logs', label: <span><HistoryOutlined /> 收款记录<Tag style={{ marginLeft: 8 }}>{financeLogs.length}</Tag></span>,
      children: financeLogs.length > 0 ? (
        <Table scroll={{ x: 720 }} columns={[
          { title: '时间', dataIndex: 'createdAt', width: 180, render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm:ss') },
          { title: '类型', dataIndex: 'type', width: 100, render: (v: string) => <Tag color={v === 'receive' ? 'green' : 'blue'}>{v === 'receive' ? '收款' : v}</Tag> },
          {
            title: '收款方式', dataIndex: 'paymentMethod', width: 120, render: (v: string) => {
              const map: Record<string, string> = { corporate_transfer: '对公转账', private_account: '私人账户', qr_code: '扫码' };
              return v ? <Tag>{map[v] || v}</Tag> : '-';
            }
          },
          { title: '金额', dataIndex: 'amount', width: 120, align: 'right', render: (v: number) => <Text type="success">+¥{Number(v).toFixed(2)}</Text> },
          { title: '备注', dataIndex: 'remark', ellipsis: true },
        ]} dataSource={financeLogs} rowKey="id" pagination={false} size="middle" />
      ) : <Empty description="暂无收款记录" />
    },
    // 分批送货订单显示送货记录Tab
    ...(data.needSplitDelivery ? [{
      key: 'delivery',
      label: <span><CarOutlined /> 送货记录<Tag style={{ marginLeft: 8 }} color={data.deliveryStatus === 'completed' ? 'success' : data.deliveryStatus === 'partial' ? 'warning' : 'default'}>{data.deliveryStatus === 'completed' ? '已完成' : data.deliveryStatus === 'partial' ? '部分送货' : '待送货'}</Tag></span>,
      children: currentTab === 'delivery' && pageActive ? (
        <SalesDeliveryPanel
          key={data.id}
          order={data}
          onCreateDelivery={onCreateDelivery}
          onViewDeliveries={onViewDeliveries}
        />
      ) : null,
    }] : []),
  ]} />
  );
};
