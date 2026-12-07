import React from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Statistic,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleOutlined,
  DollarOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import type { usePayablePayment } from "../usePayablePayment";

const { Text } = Typography;
// 付款方式选项
const paymentMethodOptions = [
  { label: "对公转账", value: "public_transfer" },
  { label: "对私转账", value: "private_transfer" },
  { label: "信用卡支付", value: "credit_card" },
];

export default function PayablePaymentModal({
  session,
}: {
  session: ReturnType<typeof usePayablePayment>;
}) {
  const {
    selectedSupplier,
    paymentOrders,
    selectedOrderIds,
    setSelectedOrderIds,
    selectedOrdersTotal,
    form,
    submitting,
  } = session;
  const supplierOrders = paymentOrders.orders;
  return (
    <Modal
      title={
        <Space>
          <DollarOutlined style={{ color: "#ff4d4f" }} />
          <span>付款 - {selectedSupplier?.name}</span>
        </Space>
      }
      open={session.visible}
      onOk={session.submit}
      confirmLoading={submitting}
      onCancel={session.close}
      width={700}
      okText="确认付款"
      okButtonProps={{ danger: true, disabled: !paymentOrders.ready }}
      cancelButtonProps={{ disabled: submitting }}
      closable={!submitting}
      maskClosable={!submitting}
    >
      {paymentOrders.status === "loading" && (
        <Alert type="info" message="正在加载订单…" showIcon />
      )}
      {paymentOrders.status === "error" && (
        <Alert type="error" message="订单加载失败，请关闭后重试" showIcon />
      )}
      {selectedSupplier && (
        <>
          <Card
            size="small"
            style={{
              marginBottom: 16,
              background: "var(--management-surface-bg, #fafafa)",
            }}
          >
            <Row gutter={16}>
              <Col span={8}>
                <Statistic
                  title="采购总额"
                  value={selectedSupplier.purchaseTotal}
                  precision={2}
                  prefix="¥"
                />
              </Col>
              <Col span={8}>
                <Statistic
                  title="已付金额"
                  value={selectedSupplier.paidTotal}
                  precision={2}
                  prefix="¥"
                  valueStyle={{ color: "#52c41a" }}
                />
              </Col>
              <Col span={8}>
                <Statistic
                  title="应付余额"
                  value={selectedSupplier.balance}
                  precision={2}
                  prefix="¥"
                  valueStyle={{
                    color: selectedSupplier.balance > 0 ? "#cf1322" : "#52c41a",
                  }}
                />
              </Col>
            </Row>
          </Card>

          {supplierOrders.length > 0 ? (
            <div style={{ marginBottom: 16 }}>
              <div style={{ marginBottom: 8 }}>
                <Text strong>待付款采购单（点击选择）：</Text>
                {selectedOrderIds.length > 0 && (
                  <Tag color="orange" style={{ marginLeft: 8 }}>
                    已选 {selectedOrderIds.length} 单，共 ¥
                    {selectedOrdersTotal.toFixed(2)}
                  </Tag>
                )}
              </div>
              <div
                style={{
                  maxHeight: 200,
                  overflow: "auto",
                  border: "1px solid #d9d9d9",
                  borderRadius: 4,
                }}
              >
                {supplierOrders.map((order) => (
                  <div
                    key={order.id}
                    style={{
                      padding: "8px 12px",
                      cursor: "pointer",
                      borderBottom: "1px solid #f0f0f0",
                      backgroundColor: selectedOrderIds.includes(order.id)
                        ? "#fff7e6"
                        : undefined,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                    onClick={() => {
                      if (submitting) return;
                      const newIds = selectedOrderIds.includes(order.id)
                        ? selectedOrderIds.filter((id) => id !== order.id)
                        : [...selectedOrderIds, order.id];
                      setSelectedOrderIds(newIds);
                      const total =
                        newIds.reduce((sum, id) => {
                          const o = supplierOrders.find((x) => x.id === id);
                          return (
                            sum + Math.round((o?.pendingAmount ?? 0) * 100)
                          );
                        }, 0) / 100;
                      form.setFieldsValue({ amount: total || undefined });
                    }}
                  >
                    <Space>
                      {selectedOrderIds.includes(order.id) ? (
                        <CheckCircleOutlined style={{ color: "#fa8c16" }} />
                      ) : (
                        <FileTextOutlined style={{ color: "#8c8c8c" }} />
                      )}
                      <Text>{order.orderNo}</Text>
                      <Text type="secondary">
                        {dayjs(order.createdAt).format("MM-DD HH:mm")}
                      </Text>
                    </Space>
                    <Space size="large">
                      <span>
                        总额:{" "}
                        <Text strong>¥{order.totalAmount.toFixed(2)}</Text>
                      </span>
                      <span>
                        已付:{" "}
                        <Text type="success">
                          ¥{order.paidAmount.toFixed(2)}
                        </Text>
                      </span>
                      <span>
                        待付:{" "}
                        <Text type="danger" strong>
                          ¥{order.pendingAmount.toFixed(2)}
                        </Text>
                      </span>
                    </Space>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <Empty
              description="暂无待付款采购单"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              style={{ margin: "16px 0" }}
            />
          )}

          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message={
              selectedOrderIds.length > 0
                ? "本次仅分摊到选中订单，超过选中订单待付金额的部分记录为预付款"
                : "未选择订单时按账期自动分摊，超出待付合计的部分记录为预付款"
            }
          />
          <Divider style={{ margin: "16px 0" }} />

          <Form form={form} disabled={submitting} layout="vertical">
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  name="amount"
                  label="付款金额"
                  rules={[
                    { required: true, message: "请输入付款金额" },
                    {
                      validator: (_, value) => {
                        if (
                          value === undefined ||
                          value === null ||
                          value === ""
                        ) {
                          return Promise.reject(new Error("请输入付款金额"));
                        }
                        if (
                          typeof value !== "number" ||
                          !Number.isFinite(value) ||
                          value <= 0 ||
                          value > 9999999999.99 ||
                          !/^\d+(?:\.\d{1,2})?$/.test(String(value))
                        ) {
                          return Promise.reject(
                            new Error(
                              "金额必须是最多两位小数的正数，且不超过 9999999999.99",
                            ),
                          );
                        }
                        return Promise.resolve();
                      },
                    },
                  ]}
                >
                  <InputNumber
                    style={{ width: "100%" }}
                    precision={2}
                    prefix="¥"
                    placeholder="请输入付款金额"
                    size="large"
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label=" ">
                  <Space>
                    <Button
                      onClick={() =>
                        form.setFieldsValue({
                          amount: selectedSupplier.balance,
                        })
                      }
                      disabled={selectedSupplier.balance <= 0}
                    >
                      全部应付 ¥{selectedSupplier.balance.toFixed(2)}
                    </Button>
                    {selectedOrdersTotal > 0 && (
                      <Button
                        type="primary"
                        ghost
                        danger
                        onClick={() =>
                          form.setFieldsValue({ amount: selectedOrdersTotal })
                        }
                      >
                        选中订单 ¥{selectedOrdersTotal.toFixed(2)}
                      </Button>
                    )}
                  </Space>
                </Form.Item>
              </Col>
            </Row>
            <Form.Item
              name="paymentMethod"
              label="付款方式"
              rules={[{ required: true, message: "请选择付款方式" }]}
            >
              <Select
                options={paymentMethodOptions}
                placeholder="请选择付款方式"
              />
            </Form.Item>
            <Form.Item name="remark" label="备注">
              <Input.TextArea rows={2} placeholder="付款备注（可选）" />
            </Form.Item>
          </Form>
        </>
      )}
    </Modal>
  );
}
