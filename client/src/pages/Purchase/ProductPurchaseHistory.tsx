import React, { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Col,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import { HistoryOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import {
  purchaseService,
  type ProductPurchaseHistoryItem,
  type ProductPurchaseHistoryPayload,
} from "../../services/purchases";
import { productService, type Product } from "../../services/products";
import { clientLogger } from "../../utils/logger";
const { Text } = Typography;

export default function ProductPurchaseHistory() {
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<number>();
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [historyData, setHistoryData] =
    useState<ProductPurchaseHistoryPayload | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const requestRef = useRef(0);
  useEffect(() => {
    let active = true;
    productService.getAllProducts().then((res) => {
      if (active && res.success)
        setProducts(Array.isArray(res.data) ? res.data : []);
    });
    return () => {
      active = false;
      requestRef.current += 1;
    };
  }, []);
  const closeHistory = () => {
    requestRef.current += 1;
    setHistoryModalVisible(false);
    setHistoryLoading(false);
    setHistoryData(null);
  };
  const changeProduct = (productId: number | undefined) => {
    closeHistory();
    setSelectedProductId(productId);
  };
  const handleProductHistorySearch = async () => {
    if (!selectedProductId) {
      message.warning("请先选择产品");
      return;
    }
    const requestId = ++requestRef.current;
    setHistoryLoading(true);
    try {
      const res = await purchaseService.getProductHistory(selectedProductId);
      if (requestId !== requestRef.current) return;
      if (res.success && res.data) {
        setHistoryData(res.data);
        setHistoryModalVisible(true);
      } else message.error(res.message || "查询失败");
    } catch (error) {
      if (requestId !== requestRef.current) return;
      clientLogger.error("查询产品采购历史失败:", error);
      message.error("查询失败");
    } finally {
      if (requestId === requestRef.current) setHistoryLoading(false);
    }
  };
  return (
    <>
      <div className="management-history-actions">
        <Select
          aria-label="查询产品采购历史"
          placeholder="选择产品查询历史"
          value={selectedProductId}
          onChange={changeProduct}
          options={products.map((p) => ({
            label: `${p.name} (${p.code})`,
            value: p.id,
          }))}
          allowClear
          showSearch
          optionFilterProp="label"
        />
        <Button
          icon={<HistoryOutlined />}
          onClick={handleProductHistorySearch}
          loading={historyLoading}
        >
          产品采购历史
        </Button>
      </div>
      <Modal
        title={
          <Space>
            <HistoryOutlined />
            <span>产品采购历史</span>
            {historyData && <Tag color="blue">{historyData.product.name}</Tag>}
          </Space>
        }
        open={historyModalVisible}
        onCancel={closeHistory}
        footer={null}
        width={800}
      >
        {historyData && (
          <>
            <Row gutter={16} style={{ marginBottom: 24 }}>
              <Col span={8}>
                <Card
                  size="small"
                  style={{
                    background: "var(--management-soft-accent-gradient)",
                    color: "var(--management-soft-accent-text)",
                  }}
                >
                  <div style={{ fontSize: 12, opacity: 0.88 }}>总供应商数</div>
                  <div style={{ fontSize: 24, fontWeight: "bold" }}>
                    {historyData.totalSuppliers} 个
                  </div>
                </Card>
              </Col>
              <Col span={8}>
                <Card
                  size="small"
                  style={{
                    background: "var(--management-soft-success-gradient)",
                    color: "var(--management-soft-success-text)",
                  }}
                >
                  <div style={{ fontSize: 12, opacity: 0.88 }}>总采购数量</div>
                  <div style={{ fontSize: 24, fontWeight: "bold" }}>
                    {historyData.totalQuantity}
                  </div>
                </Card>
              </Col>
              <Col span={8}>
                <Card
                  size="small"
                  style={{
                    background: "var(--management-soft-warning-gradient)",
                    color: "var(--management-soft-warning-text)",
                  }}
                >
                  <div style={{ fontSize: 12, opacity: 0.88 }}>总采购金额</div>
                  <div style={{ fontSize: 24, fontWeight: "bold" }}>
                    ¥{historyData.totalAmount.toFixed(2)}
                  </div>
                </Card>
              </Col>
            </Row>

            <Table
              dataSource={historyData.history}
              rowKey="supplierId"
              size="small"
              pagination={false}
              scroll={{ y: 300 }}
              columns={[
                {
                  title: "供应商名称",
                  dataIndex: "supplierName",
                  width: 180,
                },
                {
                  title: "采购次数",
                  dataIndex: "purchaseCount",
                  width: 100,
                  align: "center" as const,
                  render: (value: number) => <Tag color="blue">{value} 次</Tag>,
                },
                {
                  title: "总数量",
                  dataIndex: "totalQuantity",
                  width: 100,
                  align: "right" as const,
                },
                {
                  title: "采购单价",
                  width: 120,
                  align: "right" as const,
                  render: (
                    _value: unknown,
                    record: ProductPurchaseHistoryItem,
                  ) => (
                    <Text>
                      ¥
                      {record.totalQuantity > 0
                        ? (record.totalAmount / record.totalQuantity).toFixed(2)
                        : "0.00"}
                    </Text>
                  ),
                },
                {
                  title: "总金额",
                  dataIndex: "totalAmount",
                  width: 120,
                  align: "right" as const,
                  render: (value: number) => (
                    <Text strong style={{ color: "#52c41a" }}>
                      ¥{value.toFixed(2)}
                    </Text>
                  ),
                },
                {
                  title: "最后采购日期",
                  dataIndex: "lastPurchaseDate",
                  width: 140,
                  render: (value: string) => dayjs(value).format("YYYY-MM-DD"),
                },
              ]}
            />
          </>
        )}
      </Modal>
    </>
  );
}
