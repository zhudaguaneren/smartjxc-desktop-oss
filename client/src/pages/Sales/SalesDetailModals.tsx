import React from 'react';
import { calculateReturnPreview } from './orderReturnAmounts';
import { Alert, Button, Divider, Form, Input, InputNumber, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import { ExclamationCircleOutlined, RollbackOutlined, WarningOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { ReturnItem, SalesOrder } from './salesDetailTypes';
import { fillAllOrderReturnQuantities } from './orderReturnPayload';

const { Text } = Typography;
const { TextArea } = Input;

type PaymentProgress = {
  received: number;
  total: number;
  returned: number;
  unpaid: number;
  percent: number;
};

type ReturnSummary = {
  totalQty: number;
  totalAmount: number;
};

type SalesDetailModalsProps = {
  data: SalesOrder;
  receiveModalVisible: boolean;
  receiveAmount: number | null;
  paymentMethod?: string;
  receiveRemark: string;
  customerPaymentTerms: number;
  paymentProgress: PaymentProgress;
  returnModalVisible: boolean;
  returnItems: ReturnItem[];
  returnSummary: ReturnSummary;
  confirmLoading: boolean;
  onSetReceiveModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
  onSetReceiveAmount: React.Dispatch<React.SetStateAction<number | null>>;
  onSetPaymentMethod: React.Dispatch<React.SetStateAction<string | undefined>>;
  onSetReceiveRemark: React.Dispatch<React.SetStateAction<string>>;
  onSetReturnModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
  onSetReturnItems: React.Dispatch<React.SetStateAction<ReturnItem[]>>;
  onReceive: () => void;
  onReturn: () => void;
  onUpdateReturnQty: (itemId: number, qty: number) => void;
};

export const SalesDetailModals: React.FC<SalesDetailModalsProps> = ({
  data,
  receiveModalVisible,
  receiveAmount,
  paymentMethod,
  receiveRemark,
  customerPaymentTerms,
  paymentProgress,
  returnModalVisible,
  returnItems,
  returnSummary,
  confirmLoading,
  onSetReceiveModalVisible,
  onSetReceiveAmount,
  onSetPaymentMethod,
  onSetReceiveRemark,
  onSetReturnModalVisible,
  onSetReturnItems,
  onReceive,
  onReturn,
  onUpdateReturnQty,
}) => (
  <>
    <Modal title="记录收款" open={receiveModalVisible} onCancel={() => { onSetReceiveModalVisible(false); onSetReceiveAmount(null); onSetPaymentMethod(undefined); onSetReceiveRemark(''); }} onOk={onReceive} confirmLoading={confirmLoading} okText="确认收款">
      <Form layout="vertical">
        {customerPaymentTerms > 0 && (() => {
          const baseDate = data?.status === 'completed' ? dayjs(data.updatedAt) : dayjs(data?.createdAt);
          const dueDate = baseDate.add(customerPaymentTerms, 'day');
          const isOverdue = dayjs().isAfter(dueDate);
          const daysRemaining = dueDate.diff(dayjs(), 'day');
          const statusColor = isOverdue ? 'error' : (daysRemaining <= 7 ? 'warning' : 'processing');
          const statusText = isOverdue ? `已超期${Math.abs(daysRemaining)}天` : `剩余${daysRemaining}天`;
          const statusIcon = isOverdue ? <WarningOutlined style={{ color: '#ff4d4f' }} /> : (daysRemaining <= 7 ? <ExclamationCircleOutlined style={{ color: '#faad14' }} /> : null);
          return (
            <Alert
              message={
                <Space>
                  {statusIcon}
                  <span>账期: {customerPaymentTerms}天</span>
                  <Divider type="vertical" />
                  <span>应收款日期: {dueDate.format('YYYY-MM-DD')}</span>
                  <Tag color={statusColor}>{statusText}</Tag>
                </Space>
              }
              type={isOverdue ? 'error' : (daysRemaining <= 7 ? 'warning' : 'info')}
              showIcon
              style={{ marginBottom: 16 }}
            />
          );
        })()}
        <Form.Item label="待收金额"><Text strong style={{ fontSize: 18, color: '#cf1322' }}>¥{paymentProgress.unpaid.toFixed(2)}</Text></Form.Item>
        <Form.Item
          label="本次收款金额"
          required
          validateStatus={
            receiveAmount !== null && receiveAmount !== undefined
              ? receiveAmount <= 0
                ? 'error'
                : receiveAmount > paymentProgress.unpaid
                  ? 'warning'
                  : 'success'
              : undefined
          }
          help={
            receiveAmount !== null && receiveAmount !== undefined
              ? receiveAmount <= 0
                ? <Text type="danger"><WarningOutlined /> 收款金额必须大于0</Text>
                : receiveAmount > paymentProgress.unpaid
                  ? <Text type="warning"><WarningOutlined /> 收款金额超过待收金额 ¥{paymentProgress.unpaid.toFixed(2)}，超出部分将作为预收款</Text>
                  : null
              : null
          }
        >
          <InputNumber
            style={{ width: '100%' }}
            min={0.01}
            precision={2}
            value={receiveAmount}
            onChange={(v) => onSetReceiveAmount(v)}
            prefix="¥"
            placeholder="请输入收款金额"
            status={
              receiveAmount !== null && receiveAmount !== undefined
                ? receiveAmount <= 0
                  ? 'error'
                  : receiveAmount > paymentProgress.unpaid
                    ? 'warning'
                    : undefined
                : undefined
            }
          />
        </Form.Item>
        {receiveAmount !== null && receiveAmount !== undefined && receiveAmount > paymentProgress.unpaid && (
          <Alert
            message="超额收款提醒"
            description={
              <div>
                <p>您输入的收款金额 <Text strong>¥{receiveAmount.toFixed(2)}</Text> 超过了待收金额 <Text strong>¥{paymentProgress.unpaid.toFixed(2)}</Text></p>
                <p>超出的 <Text type="warning" strong>¥{(receiveAmount - paymentProgress.unpaid).toFixed(2)}</Text> 将作为该客户的预收款，可用于抵扣后续订单。</p>
              </div>
            }
            type="warning"
            showIcon
            icon={<WarningOutlined />}
            style={{ marginBottom: 16 }}
          />
        )}
        <Form.Item label="收款方式">
          <Select
            placeholder="请选择收款方式"
            value={paymentMethod}
            onChange={onSetPaymentMethod}
            allowClear
            options={[
              { label: '对公转账收款', value: 'corporate_transfer' },
              { label: '私人账户收款', value: 'private_account' },
              { label: '扫码收款', value: 'qr_code' },
            ]}
          />
        </Form.Item>
        <Form.Item label="备注"><TextArea rows={2} value={receiveRemark} onChange={(e) => onSetReceiveRemark(e.target.value)} placeholder="可选填收款备注" /></Form.Item>
      </Form>
    </Modal>

    <Modal
      title={<Space><RollbackOutlined style={{ color: '#ff4d4f' }} /><span>销售退货</span></Space>}
      open={returnModalVisible}
      onCancel={() => { onSetReturnModalVisible(false); onSetReturnItems([]); }}
      onOk={onReturn}
      confirmLoading={confirmLoading}
      okText="确认退货"
      okType="danger"
      width={700}
    >
      <Alert message="退货后，商品将返回库存，已收款项需要另行处理退款。" type="warning" showIcon style={{ marginBottom: 16 }} />

      <div style={{ marginBottom: 16 }}>
        <Text strong>销售单：</Text> {data.orderNo}
      </div>

      <Table
        dataSource={returnItems}
        rowKey="itemId"
        pagination={false}
        size="small"
        columns={[
          { title: '商品编码', dataIndex: 'code', width: 90 },
          { title: '商品名称', dataIndex: 'name', ellipsis: true },
          { title: '单位', dataIndex: 'unit', width: 50, align: 'center' },
          { title: '单价', dataIndex: 'price', width: 70, align: 'right', render: (v: number) => `¥${v.toFixed(2)}` },
          { title: '原数量', dataIndex: 'originalQty', width: 60, align: 'center' },
          { title: '已退', dataIndex: 'returnedQty', width: 50, align: 'center', render: (v: number) => <Text type="secondary">{v}</Text> },
          { title: '可退', dataIndex: 'maxQuantity', width: 50, align: 'center', render: (v: number) => <Text type="warning">{v}</Text> },
          {
            title: '本次退货',
            dataIndex: 'returnQuantity',
            width: 100,
            render: (v: number, record: ReturnItem) => (
              <InputNumber
                value={v}
                min={0}
                max={record.maxQuantity}
                precision={0}
                onChange={(val) => onUpdateReturnQty(record.itemId, val ?? 0)}
                size="small"
                style={{ width: 70 }}
              />
            )
          },
          {
            title: '退货金额',
            width: 90,
            align: 'right',
            render: (_value: unknown, record: ReturnItem) => (
              <Text type="danger">¥{calculateReturnPreview(record).toFixed(2)}</Text>
            )
          }
        ]}
        summary={() => (
          <Table.Summary fixed>
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={7}>
                <Text strong>退货合计</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="center">
                <Text strong>{returnSummary.totalQty}</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={2} align="right">
                <Text strong type="danger">¥{returnSummary.totalAmount.toFixed(2)}</Text>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          </Table.Summary>
        )}
      />

      <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between' }}>
        <Space>
          <Button size="small" onClick={() => {
            onSetReturnItems(items => fillAllOrderReturnQuantities(items));
          }}>全部退货</Button>
          <Button size="small" onClick={() => {
            onSetReturnItems(items => items.map(item => ({ ...item, returnQuantity: 0 })));
          }}>清空数量</Button>
        </Space>
      </div>
    </Modal>
  </>
);
