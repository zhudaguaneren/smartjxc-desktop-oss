import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Result,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  AccountBookOutlined,
  DollarOutlined,
  PieChartOutlined,
  ReloadOutlined,
  RiseOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import {
  financeService,
  type OrderProfitDetail,
  type OrderProfitDetailItem,
} from '../../../services/finances';

const { Text } = Typography;

interface OrderProfitDetailDrawerProps {
  open: boolean;
  orderId: number | null;
  onClose: () => void;
}

const getErrorMessage = (error: unknown, fallbackMessage: string) =>
  error instanceof Error && error.message ? error.message : fallbackMessage;

const toNumber = (value: string | number | null | undefined): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const formatMoney = (value: string | number | null | undefined) => `¥${toNumber(value).toFixed(2)}`;

const COST_SOURCE_META: Record<
  OrderProfitDetailItem['costSource'],
  { text: string; color: string }
> = {
  snapshot: { text: '成本快照', color: 'blue' },
  linked_purchase: { text: '采购回填', color: 'cyan' },
  product_cost: { text: '商品成本', color: 'gold' },
  missing: { text: '成本待归集', color: 'orange' },
};

export default function OrderProfitDetailDrawer({
  open,
  orderId,
  onClose,
}: OrderProfitDetailDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<OrderProfitDetail | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const fetchDetail = useCallback(async () => {
    if (!orderId) {
      setDetail(null);
      return;
    }

    setLoading(true);
    setErrorMessage('');

    try {
      const res = await financeService.getOrderProfitDetail(orderId);
      if (res.success && res.data) {
        setDetail(res.data);
        return;
      }

      setDetail(null);
      setErrorMessage(res.message || '获取订单利润详情失败');
    } catch (error) {
      setDetail(null);
      setErrorMessage(getErrorMessage(error, '获取订单利润详情失败'));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (!open || !orderId) {
      return;
    }

    void fetchDetail();
  }, [open, orderId, fetchDetail]);

  const summary = useMemo(() => {
    if (!detail) {
      return {
        totalEffectiveQuantity: 0,
        totalSalesAmount: 0,
        totalCostAmount: 0,
        totalGrossProfit: 0,
        totalAllocatedExtraCost: 0,
        totalNetProfit: 0,
        pendingCostItemCount: 0,
      };
    }

    return detail.items.reduce(
      (acc, item) => {
        const costFinal = !item.costMissing;
        return {
          totalEffectiveQuantity: acc.totalEffectiveQuantity + item.effectiveQuantity,
          totalSalesAmount: acc.totalSalesAmount + toNumber(item.salesAmount),
          totalCostAmount: acc.totalCostAmount + (costFinal ? toNumber(item.costAmount) : 0),
          totalGrossProfit: acc.totalGrossProfit + (costFinal ? toNumber(item.grossProfit) : 0),
          totalAllocatedExtraCost:
            acc.totalAllocatedExtraCost + (costFinal ? toNumber(item.allocatedExtraCost) : 0),
          totalNetProfit: acc.totalNetProfit + (costFinal ? toNumber(item.netProfit) : 0),
          pendingCostItemCount: acc.pendingCostItemCount + (costFinal ? 0 : 1),
        };
      },
      {
        totalEffectiveQuantity: 0,
        totalSalesAmount: 0,
        totalCostAmount: 0,
        totalGrossProfit: 0,
        totalAllocatedExtraCost: 0,
        totalNetProfit: 0,
        pendingCostItemCount: 0,
      },
    );
  }, [detail]);

  const columns: ColumnsType<OrderProfitDetailItem> = [
    {
      title: '商品',
      key: 'product',
      width: 220,
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600 }}>{record.productName}</div>
          <div style={{ fontSize: 12, color: '#8c8c8c' }}>
            {record.productCode} / {record.productSpec || '-'}
          </div>
        </div>
      ),
    },
    {
      title: '销售单价',
      dataIndex: 'salePrice',
      key: 'salePrice',
      align: 'right',
      width: 100,
      render: (value: string) => formatMoney(value),
    },
    {
      title: '实销数量',
      key: 'effectiveQuantity',
      align: 'center',
      width: 110,
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600 }}>{record.effectiveQuantity}</div>
          {record.returnedQuantity > 0 && (
            <div style={{ fontSize: 12, color: '#fa8c16' }}>
              原 {record.originalQuantity} / 退 {record.returnedQuantity}
            </div>
          )}
        </div>
      ),
    },
    {
      title: '销售金额',
      dataIndex: 'salesAmount',
      key: 'salesAmount',
      align: 'right',
      width: 110,
      render: (value: string) => formatMoney(value),
    },
    {
      title: '采购单价',
      dataIndex: 'costUnitPrice',
      key: 'costUnitPrice',
      align: 'right',
      width: 110,
      render: (value: string | null, record) =>
        record.costMissing ? <Text type="warning">待归集</Text> : formatMoney(value),
    },
    {
      title: '采购成本',
      dataIndex: 'costAmount',
      key: 'costAmount',
      align: 'right',
      width: 110,
      render: (value: string, record) =>
        record.costMissing ? <Text type="warning">待归集</Text> : formatMoney(value),
    },
    {
      title: '毛利润',
      dataIndex: 'grossProfit',
      key: 'grossProfit',
      align: 'right',
      width: 110,
      render: (value: string, record) => {
        if (record.costMissing) return <Text type="warning">待归集</Text>;
        const numeric = toNumber(value);
        const color = numeric > 0 ? '#389e0d' : numeric < 0 ? '#cf1322' : '#262626';
        return <span style={{ color, fontWeight: 600 }}>{formatMoney(value)}</span>;
      },
    },
    {
      title: '分摊费用',
      dataIndex: 'allocatedExtraCost',
      key: 'allocatedExtraCost',
      align: 'right',
      width: 110,
      render: (value: string) => formatMoney(value),
    },
    {
      title: '净利润',
      dataIndex: 'netProfit',
      key: 'netProfit',
      align: 'right',
      width: 110,
      render: (value: string, record) => {
        if (record.costMissing) return <Text type="warning">待归集</Text>;
        const numeric = toNumber(value);
        const color = numeric > 0 ? '#389e0d' : numeric < 0 ? '#cf1322' : '#262626';
        return <span style={{ color, fontWeight: 700 }}>{formatMoney(value)}</span>;
      },
    },
    {
      title: '净利率',
      dataIndex: 'profitRate',
      key: 'profitRate',
      align: 'center',
      width: 90,
      render: (value: string, record) => {
        if (record.costMissing) return <Tag>待归集</Tag>;
        const numeric = toNumber(value);
        const color = numeric > 20 ? 'green' : numeric > 10 ? 'gold' : numeric > 0 ? 'blue' : 'red';
        return <Tag color={color}>{numeric.toFixed(2)}%</Tag>;
      },
    },
    {
      title: '成本来源',
      dataIndex: 'costSource',
      key: 'costSource',
      align: 'center',
      width: 110,
      render: (value: OrderProfitDetailItem['costSource']) => {
        const meta = COST_SOURCE_META[value];
        return <Tag color={meta.color}>{meta.text}</Tag>;
      },
    },
  ];

  return (
    <Drawer
      title="订单利润详情"
      open={open}
      onClose={onClose}
      width={1040}
      destroyOnClose={false}
    >
      {loading && !detail ? (
        <div>
          <Skeleton active paragraph={{ rows: 2 }} style={{ marginBottom: 16 }} />
          <Skeleton active paragraph={{ rows: 6 }} />
        </div>
      ) : null}

      {!loading && errorMessage ? (
        <Result
          status="error"
          title="订单利润详情加载失败"
          subTitle={errorMessage}
          extra={[
            <Button key="retry" type="primary" icon={<ReloadOutlined />} onClick={() => void fetchDetail()}>
              重试
            </Button>,
          ]}
        />
      ) : null}

      {!loading && !errorMessage && !detail ? <Empty description="暂无订单利润详情" /> : null}

      {detail ? (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Descriptions
            size="small"
            bordered
            column={2}
            items={[
              { key: 'orderNo', label: '订单号', children: detail.orderNo },
              { key: 'status', label: '状态', children: <Tag color="processing">{detail.status}</Tag> },
              { key: 'customer', label: '客户', children: detail.customerName || '-' },
              {
                key: 'createdAt',
                label: '下单时间',
                children: detail.createdAt ? dayjs(detail.createdAt).format('YYYY-MM-DD HH:mm:ss') : '-',
              },
            ]}
          />

          {detail.hasMissingCost && (
            <Alert
              type="warning"
              showIcon
              icon={<WarningOutlined />}
              message="成本待归集"
              description={`该订单有 ${detail.missingCostItemCount} 个商品尚未完成成本归集，当前不计入最终毛利。`}
            />
          )}

          <div
            style={{
              display: 'grid',
              gap: 12,
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            }}
          >
            <Card size="small">
              <Statistic title="实际销售额" value={toNumber(detail.salesAmount)} precision={2} prefix={<DollarOutlined />} />
            </Card>
            <Card size="small">
              <Statistic
                title="采购成本"
                value={detail.hasMissingCost ? '待归集' : toNumber(detail.costAmount)}
                precision={detail.hasMissingCost ? undefined : 2}
                prefix={<AccountBookOutlined />}
              />
            </Card>
            <Card size="small">
              <Statistic title="其他费用" value={toNumber(detail.extraCostTotal)} precision={2} prefix={<WarningOutlined />} />
            </Card>
            <Card size="small">
              <Statistic
                title="净利润"
                value={detail.hasMissingCost ? '待归集' : toNumber(detail.grossProfit)}
                precision={detail.hasMissingCost ? undefined : 2}
                prefix={<RiseOutlined />}
                valueStyle={{
                  color: detail.hasMissingCost
                    ? '#d97706'
                    : toNumber(detail.grossProfit) >= 0
                      ? '#389e0d'
                      : '#cf1322',
                }}
              />
            </Card>
            <Card size="small">
              <Statistic
                title="净利率"
                value={detail.hasMissingCost ? '待归集' : toNumber(detail.profitRate)}
                precision={detail.hasMissingCost ? undefined : 2}
                suffix={detail.hasMissingCost ? undefined : '%'}
                prefix={<PieChartOutlined />}
              />
            </Card>
          </div>

          <Alert
            type="info"
            showIcon
            message="费用说明"
            description={
              <Space size="large" wrap>
                <span>原销售额 {formatMoney(detail.originalSalesAmount)}</span>
                <span>退货金额 {formatMoney(detail.returnedAmount)}</span>
                <span>其他费用 {formatMoney(detail.extraCostTotal)}</span>
                <span>税金 {formatMoney(detail.taxCost)}</span>
                <span>运费 {formatMoney(detail.transportationCost)}</span>
                <Text type="secondary">其他费用按商品销售金额占比分摊</Text>
              </Space>
            }
          />

          <Table
            rowKey="id"
            size="small"
            scroll={{ x: 1280 }}
            pagination={false}
            columns={columns}
            dataSource={detail.items}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={3}>
                    <Text strong>合计</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">
                    <Text strong>{formatMoney(summary.totalSalesAmount)}</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={2} align="right">
                    <Text type="secondary">-</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right">
                    <Text strong type={detail.hasMissingCost ? 'warning' : undefined}>
                      {detail.hasMissingCost ? '待归集' : formatMoney(summary.totalCostAmount)}
                    </Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={4} align="right">
                    <Text strong type={detail.hasMissingCost ? 'warning' : undefined}>
                      {detail.hasMissingCost ? '待归集' : formatMoney(summary.totalGrossProfit)}
                    </Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={5} align="right">
                    <Text strong>{formatMoney(summary.totalAllocatedExtraCost)}</Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={6} align="right">
                    <Text
                      strong
                      type={detail.hasMissingCost ? 'warning' : undefined}
                      style={detail.hasMissingCost ? undefined : { color: summary.totalNetProfit >= 0 ? '#389e0d' : '#cf1322' }}
                    >
                      {detail.hasMissingCost ? '待归集' : formatMoney(summary.totalNetProfit)}
                    </Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={7} align="center">
                    <Text strong type={detail.hasMissingCost ? 'warning' : undefined}>
                      {detail.hasMissingCost ? '待归集' : `${toNumber(detail.profitRate).toFixed(2)}%`}
                    </Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={8} align="center">
                    <Text type="secondary">{summary.totalEffectiveQuantity} 件</Text>
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
        </Space>
      ) : null}
    </Drawer>
  );
}
