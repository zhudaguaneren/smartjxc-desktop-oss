import React from 'react';
import { Button, InputNumber, Space, Tooltip, Typography } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import QuickQuantity from '../../components/QuickQuantity';
import type { ProductItem } from './purchaseCreateTypes';

const { Text } = Typography;

type BuildPurchaseCreateColumnsOptions = {
  disabled?: boolean;
  showPriceErrors?: boolean;
  priceErrorIdPrefix?: string;
  updateItem: <K extends keyof ProductItem>(index: number, field: K, value: ProductItem[K]) => void;
  removeItem: (index: number) => void;
};

export const buildPurchaseCreateColumns = ({
  disabled = false,
  showPriceErrors = false,
  priceErrorIdPrefix = "purchase-create-price",
  updateItem,
  removeItem,
}: BuildPurchaseCreateColumnsOptions) => [
    {
      title: '序号',
      width: 60,
      render: (_value: unknown, _record: ProductItem, index: number) => index + 1,
    },
    {
      title: '商品名称',
      dataIndex: 'name',
      width: 220,
      render: (name: string, record: ProductItem) => (
        <Space direction="vertical" size={0}>
          <Space size={8}>
            <Text strong>
              {name}
            </Text>
          </Space>
          {record.stockQty !== undefined && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              当前库存: {record.stockQty} {record.unit}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: '单位',
      dataIndex: 'unit',
      width: 80,
      align: 'center' as const,
    },
    {
      title: '采购单价',
      dataIndex: 'price',
      width: 180,
      render: (_value: unknown, record: ProductItem, index: number) => {
        const invalidPrice = showPriceErrors && (!record.price || record.price <= 0);
        return (
        <Space direction="vertical" size={0} style={{ width: '100%' }} data-product-price-id={record.productId}>
        <InputNumber
          aria-label={`${record.name}采购单价`}
          aria-invalid={invalidPrice}
          aria-describedby={invalidPrice ? `${priceErrorIdPrefix}-${record.productId}` : undefined}
          status={invalidPrice ? 'error' : undefined}
          prefix="¥"
          value={record.price}
          onChange={(value) => updateItem(index, 'price', value)}
          min={0}
          step={0.01}
          style={{ width: '100%' }}
          precision={2}
          disabled={disabled}
        />
        {invalidPrice && <Text type="danger" id={`${priceErrorIdPrefix}-${record.productId}`}>采购单价须大于 0</Text>}
        </Space>
      );
      },
    },
    {
      title: '数量',
      dataIndex: 'quantity',
      width: 220,
      render: (_value: unknown, record: ProductItem, index: number) => (
        <QuickQuantity
          value={record.quantity}
          onChange={(value) => updateItem(index, 'quantity', value)}
          min={1}
          presets={[1, 5, 10, 20, 50, 100]}
          showPresets={true}
          disabled={disabled}
        />
      ),
    },
    {
      title: '金额',
      width: 140,
      render: (_value: unknown, record: ProductItem) => {
        const totalAmt = (record.price || 0) * record.quantity;
        return (
          <Space direction="vertical" size={0}>
            <Text strong style={{ color: '#1890ff' }}>¥{totalAmt.toFixed(2)}</Text>
          </Space>
        );
      },
    },
    {
      title: '操作',
      width: 80,
      align: 'center' as const,
      render: (_value: unknown, _record: ProductItem, index: number) => (
        <Tooltip title="删除">
          <Button
            disabled={disabled}
            type="text"
            danger
            icon={<DeleteOutlined />}
            onClick={() => removeItem(index)}
          />
        </Tooltip>
      ),
    },
  ];
