import { Button, Col, Row, Space, Statistic } from "antd";
import { ClearOutlined } from "@ant-design/icons";

interface SalesCreateSummaryProps {
  disabled?: boolean;
  summary: { totalItems: number; totalQty: number; totalAmount: number };
  itemCount: number;
  clearItems: () => void;
}

export function SalesCreateSummary({
  disabled = false,
  summary,
  itemCount,
  clearItems,
}: SalesCreateSummaryProps) {
  return (
    <Row className="order-create-summary" gutter={[24, 16]} style={{ marginBottom: 16 }}>
      <Col xs={12} sm={6} xl={4}>
        <Statistic title="商品种类" value={summary.totalItems} suffix="种" />
      </Col>
      <Col xs={12} sm={6} xl={4}>
        <Statistic title="商品数量" value={summary.totalQty} suffix="件" />
      </Col>
      <Col xs={24} sm={12} xl={6}>
        <Statistic
          title="合计金额"
          value={summary.totalAmount}
          prefix="¥"
          precision={2}
          valueStyle={{ color: "#52c41a" }}
        />
      </Col>
      <Col xs={24} xl={10} style={{ textAlign: "right", paddingTop: 16 }}>
        <Space wrap>
          <Button
            icon={<ClearOutlined />}
            onClick={clearItems}
            disabled={disabled || itemCount === 0}
          >
            清空列表
          </Button>
        </Space>
      </Col>
    </Row>
  );
}
