import { Alert, Space, Tag } from "antd";
import { WarningOutlined } from "@ant-design/icons";
import type { InsufficientStockItem } from "../salesCreateTypes";

interface SalesStockShortageAlertProps {
  insufficientStockItems: InsufficientStockItem[];
}

export function SalesStockShortageAlert({
  insufficientStockItems,
}: SalesStockShortageAlertProps) {
  return (
    <Alert
      message={
        <Space>
          <WarningOutlined />
          <span>
            当前可用库存不足，缺口{" "}
            {insufficientStockItems.reduce(
              (sum, item) => sum + item.shortage,
              0,
            )}{" "}
            件
          </span>
        </Space>
      }
      description={
        <Space wrap>
          {insufficientStockItems.map((item) => (
            <Tag key={item.productId} color="red">
              {item.name}: 需要 {item.quantity}，库存 {item.stockQty ?? 0}
              ，缺口 {item.shortage}
            </Tag>
          ))}
        </Space>
      }
      type="warning"
      showIcon={false}
      style={{ marginBottom: 16 }}
    />
  );
}
