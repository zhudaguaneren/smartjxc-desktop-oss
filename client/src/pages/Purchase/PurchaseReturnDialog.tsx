import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  InputNumber,
  Modal,
  Space,
  Table,
  Typography,
  message,
} from "antd";
import { RollbackOutlined } from "@ant-design/icons";
import {
  purchaseService,
  type PurchaseItem,
  type PurchaseOrder,
} from "../../services/purchases";
import {
  calculateReturnPreview,
  sumReturnAmounts,
} from "../Sales/orderReturnAmounts";
import {
  buildOrderReturnPayload,
  fillAllOrderReturnQuantities,
  updateOrderReturnQuantity,
  type OrderReturnRow,
} from "../Sales/orderReturnPayload";
const { Text } = Typography;
interface ReturnItem extends OrderReturnRow {
  amount: number;
  name: string;
  code: string;
  price: number;
  quantity: number;
  returnedQty: number;
}
interface PurchaseReturnDialogProps {
  order: Pick<PurchaseOrder, "id" | "orderNo"> & { items: PurchaseItem[] };
  onClose: () => void;
  onSaved: () => void;
}
export default function PurchaseReturnDialog({
  order,
  onClose,
  onSaved,
}: PurchaseReturnDialogProps) {
  const mountedRef = useRef(false);
  const [returnLoading, setReturnLoading] = useState(false);
  const [returnItems, setReturnItems] = useState<ReturnItem[]>(() =>
    order.items.map((item) => ({
      itemId: item.id,
      productId: item.productId,
      name: item.snapshot_product_name || item.product?.name || "",
      code: item.snapshot_product_code || item.product?.code || "",
      price: Number(item.price),
      quantity: item.quantity,
      returnedQty: Number(item.returnedQty || 0),
      amount: Number(item.amount),
      maxQuantity: Math.max(0, item.quantity - Number(item.returnedQty || 0)),
      returnQuantity: 0,
    })),
  );
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const handleReturnQuantityChange = (itemId: number, qty: number | null) => {
    setReturnItems((items) => updateOrderReturnQuantity(items, itemId, qty));
  };
  const handleFillAllReturn = () => {
    setReturnItems((items) => fillAllOrderReturnQuantities(items));
  };
  const returnSummary = useMemo(() => {
    const items = returnItems.filter((i) => i.returnQuantity > 0);
    const totalQty = items.reduce((sum, i) => sum + i.returnQuantity, 0);
    const totalAmount = sumReturnAmounts(items.map(calculateReturnPreview));
    return { items, totalQty, totalAmount };
  }, [returnItems]);
  const handleReturn = async () => {
    if (returnSummary.items.length === 0) {
      message.warning("请选择要退货的商品和数量");
      return;
    }
    setReturnLoading(true);
    try {
      const res = await purchaseService.returnPurchase(order.id, {
        items: buildOrderReturnPayload(returnSummary.items),
        remark: `退货-${order.orderNo}`,
      });
      if (res.success) {
        if (!mountedRef.current) return;
        message.success("退货成功");
        onSaved();
        onClose();
      }
    } finally {
      if (mountedRef.current) setReturnLoading(false);
    }
  };

  return (
    <Modal
      title={
        <Space>
          <RollbackOutlined style={{ color: "#ff4d4f" }} />
          <span>采购退货</span>
        </Space>
      }
      open
      onCancel={() => {
        if (!returnLoading) onClose();
      }}
      closable={!returnLoading}
      maskClosable={!returnLoading}
      keyboard={!returnLoading}
      cancelButtonProps={{ disabled: returnLoading }}
      onOk={handleReturn}
      confirmLoading={returnLoading}
      okText="确认退货"
      okType="danger"
      width={800}
    >
      <Alert
        message="退货后，商品将从库存扣减"
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
      />
      <div
        style={{
          marginBottom: 16,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Text>选择要退货的商品和数量：</Text>
        <Button
          size="small"
          onClick={handleFillAllReturn}
          disabled={returnLoading}
        >
          全部退货
        </Button>
      </div>
      <Table
        dataSource={returnItems}
        rowKey="itemId"
        pagination={false}
        size="small"
        columns={[
          { title: "商品编码", dataIndex: "code", width: 120 },
          { title: "商品名称", dataIndex: "name", ellipsis: true },
          {
            title: "采购数量",
            dataIndex: "quantity",
            width: 90,
            align: "center",
          },
          {
            title: "已退数量",
            dataIndex: "returnedQty",
            width: 90,
            align: "center",
            render: (v: number) => (
              <Text type={v > 0 ? "warning" : undefined}>{v}</Text>
            ),
          },
          {
            title: "可退数量",
            key: "canReturn",
            width: 90,
            align: "center",
            render: (_value: unknown, record: ReturnItem) => (
              <Text strong>{record.maxQuantity}</Text>
            ),
          },
          {
            title: "本次退货",
            key: "returnQty",
            width: 120,
            render: (_value: unknown, record: ReturnItem) => {
              const max = record.maxQuantity;
              return max > 0 ? (
                <InputNumber
                  aria-label={`${record.name}退货数量`}
                  disabled={returnLoading}
                  min={0}
                  max={max}
                  precision={0}
                  value={record.returnQuantity}
                  onChange={(value) =>
                    handleReturnQuantityChange(record.itemId, value)
                  }
                  style={{ width: 80 }}
                  size="small"
                />
              ) : (
                <Text type="secondary">已退完</Text>
              );
            },
          },
          {
            title: "退货金额",
            key: "amount",
            width: 100,
            align: "right",
            render: (_value: unknown, record: ReturnItem) => (
              <Text type={record.returnQuantity > 0 ? "danger" : undefined}>
                ¥{calculateReturnPreview(record).toFixed(2)}
              </Text>
            ),
          },
        ]}
      />
      {returnSummary.totalQty > 0 && (
        <div
          style={{
            marginTop: 16,
            padding: 12,
            background: "#fff7e6",
            borderRadius: 4,
          }}
        >
          <Space size="large">
            <span>
              退货商品: <Text strong>{returnSummary.items.length}</Text> 种
            </span>
            <span>
              退货数量: <Text strong>{returnSummary.totalQty}</Text> 件
            </span>
            <span>
              退货金额:{" "}
              <Text strong type="danger">
                ¥{returnSummary.totalAmount.toFixed(2)}
              </Text>
            </span>
          </Space>
        </div>
      )}
    </Modal>
  );
}
