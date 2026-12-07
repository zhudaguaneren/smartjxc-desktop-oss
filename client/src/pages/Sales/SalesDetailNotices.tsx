import { Alert, Space, Tag, Typography } from "antd";
import { WarningOutlined } from "@ant-design/icons";
import type { InsufficientStockItem, SalesOrder } from "./salesDetailTypes";

const { Text } = Typography;

interface SalesDetailNoticesProps {
  data: SalesOrder;
  ordinaryDraft: boolean;
  canApprove: boolean;
  canConfirmDraft: boolean;
  insufficientStockItems: InsufficientStockItem[];
}

export function SalesDetailNotices({
  data,
  ordinaryDraft,
  canApprove,
  canConfirmDraft,
  insufficientStockItems,
}: SalesDetailNoticesProps) {
  const draftNotice = ordinaryDraft
    ? canApprove
      ? canConfirmDraft
        ? "核对商品和金额后，请使用「确认销售单」。"
        : "请刷新详情并核对单号后确认销售单。"
      : "核对商品和金额后，由有确认权限的人员确认销售单。"
    : "请刷新详情并核对单号后确认销售单。";
  return (
    <>
      {data.status === "draft" && (
        <>
          <Alert
            message="该销售单为草稿状态"
            description={draftNotice}
            type="info"
            showIcon
            style={{ marginBottom: 24 }}
          />
        </>
      )}
      {data.status === "draft" && insufficientStockItems.length > 0 && (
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
            <div>
              <div style={{ marginBottom: 8 }}>
                {insufficientStockItems.map((item) => (
                  <Tag
                    key={item.productId}
                    color="red"
                    style={{ marginBottom: 4 }}
                  >
                    {item.name}: 需要 {item.quantity}，库存{" "}
                    {item.product?.stockQty ?? 0}，缺口 {item.shortage}
                  </Tag>
                ))}
              </div>
              {data.needSplitDelivery && (
                <Text type="secondary">
                  该销售单已启用分批送货，确认时不出库，按实际送货批次扣减库存。
                </Text>
              )}
            </div>
          }
          type="warning"
          showIcon={false}
          style={{ marginBottom: 24 }}
        />
      )}
      {data.status === "cancelled" && (
        <Alert
          message="该销售单已作废"
          type="error"
          showIcon
          style={{ marginBottom: 24 }}
        />
      )}
    </>
  );
}
