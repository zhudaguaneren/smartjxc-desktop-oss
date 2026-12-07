import React from 'react';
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
  WarningOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import type { useReceivableCollection } from "../useReceivableCollection";

const { Text } = Typography;

export default function ReceivableReceiveModal({
  session,
}: {
  session: ReturnType<typeof useReceivableCollection>;
}) {
  const {
    selectedCustomer,
    paymentOrders,
    selectedOrderIds,
    setSelectedOrderIds,
    selectedOrdersTotal,
    form,
    submitting,
    currentReceiveAmount,
    setCurrentReceiveAmount,
  } = session;
  const customerOrders = paymentOrders.orders;
  return (
    <Modal
      title={
        <Space>
          <DollarOutlined style={{ color: "#52c41a" }} />
          <span>
            收款 - {selectedCustomer?.shortName || selectedCustomer?.name}
          </span>
        </Space>
      }
      open={session.visible}
      onOk={session.submit}
      confirmLoading={submitting}
      okButtonProps={{ disabled: !paymentOrders.ready }}
      cancelButtonProps={{ disabled: submitting }}
      closable={!submitting}
      maskClosable={!submitting}
      onCancel={session.close}
      width={700}
      okText="确认收款"
    >
      {paymentOrders.status === "loading" && (
        <Alert type="info" message="正在加载订单…" showIcon />
      )}
      {paymentOrders.status === "error" && (
        <Alert type="error" message="订单加载失败，请关闭后重试" showIcon />
      )}
      {selectedCustomer && (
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
                  title="销售总额"
                  value={selectedCustomer.salesTotal}
                  precision={2}
                  prefix="¥"
                />
              </Col>
              <Col span={8}>
                <Statistic
                  title="已收金额"
                  value={selectedCustomer.receivedTotal}
                  precision={2}
                  prefix="¥"
                  valueStyle={{ color: "#52c41a" }}
                />
              </Col>
              <Col span={8}>
                <Statistic
                  title="应收余额"
                  value={selectedCustomer.balance}
                  precision={2}
                  prefix="¥"
                  valueStyle={{
                    color: selectedCustomer.balance > 0 ? "#cf1322" : "#52c41a",
                  }}
                />
              </Col>
            </Row>
          </Card>

          {customerOrders.length > 0 ? (
            <div style={{ marginBottom: 16 }}>
              <div style={{ marginBottom: 8 }}>
                <Text strong>待收款销售单（点击选择）：</Text>
                {selectedOrderIds.length > 0 && (
                  <Tag color="blue" style={{ marginLeft: 8 }}>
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
                {customerOrders.map((order) => (
                  <div
                    key={order.id}
                    style={{
                      padding: "8px 12px",
                      cursor: "pointer",
                      borderBottom: "1px solid #f0f0f0",
                      backgroundColor: selectedOrderIds.includes(order.id)
                        ? "#e6f7ff"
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
                          const o = customerOrders.find((x) => x.id === id);
                          return (
                            sum + Math.round((o?.pendingAmount ?? 0) * 100)
                          );
                        }, 0) / 100;
                      form.setFieldsValue({ amount: total || undefined });
                    }}
                  >
                    <Space>
                      {selectedOrderIds.includes(order.id) ? (
                        <CheckCircleOutlined style={{ color: "#1890ff" }} />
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
                        已收:{" "}
                        <Text type="success">
                          ¥{(order.receivedAmount ?? 0).toFixed(2)}
                        </Text>
                      </span>
                      <span>
                        待收:{" "}
                        <Text type="danger" strong>
                          ¥{(order.pendingAmount ?? 0).toFixed(2)}
                        </Text>
                      </span>
                    </Space>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <Empty
              description="暂无待收款销售单"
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
                ? "本次仅分摊到选中订单，超过选中订单待收金额的部分记录为预收款"
                : "未选择订单时按账期自动分摊，超出待收合计的部分记录为预收款"
            }
          />
          <Divider style={{ margin: "16px 0" }} />

          <Form
            form={form}
            disabled={submitting}
            layout="vertical"
            onValuesChange={(changed) => {
              if ("amount" in changed) {
                setCurrentReceiveAmount(changed.amount);
              }
            }}
          >
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  name="amount"
                  label="收款金额"
                  validateStatus={
                    currentReceiveAmount !== null &&
                    currentReceiveAmount !== undefined
                      ? currentReceiveAmount <= 0
                        ? "error"
                        : currentReceiveAmount > selectedCustomer.balance &&
                            selectedCustomer.balance > 0
                          ? "warning"
                          : "success"
                      : undefined
                  }
                  help={
                    currentReceiveAmount !== null &&
                    currentReceiveAmount !== undefined ? (
                      currentReceiveAmount <= 0 ? (
                        <Text type="danger">
                          <WarningOutlined /> 收款金额必须大于0
                        </Text>
                      ) : currentReceiveAmount > selectedCustomer.balance &&
                        selectedCustomer.balance > 0 ? (
                        <Text type="warning">
                          <WarningOutlined /> 收款金额超过应收余额 ¥
                          {selectedCustomer.balance.toFixed(2)}
                          ，超出部分将作为预收款
                        </Text>
                      ) : null
                    ) : null
                  }
                  rules={[
                    { required: true, message: "请输入收款金额" },
                    {
                      validator: (_, value) => {
                        if (
                          value === undefined ||
                          value === null ||
                          value === ""
                        ) {
                          return Promise.reject(new Error("请输入收款金额"));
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
                    placeholder="请输入收款金额"
                    size="large"
                    status={
                      currentReceiveAmount !== null &&
                      currentReceiveAmount !== undefined
                        ? currentReceiveAmount <= 0
                          ? "error"
                          : currentReceiveAmount > selectedCustomer.balance &&
                              selectedCustomer.balance > 0
                            ? "warning"
                            : undefined
                        : undefined
                    }
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label=" ">
                  <Space>
                    <Button
                      onClick={() => {
                        form.setFieldsValue({
                          amount: selectedCustomer.balance,
                        });
                        setCurrentReceiveAmount(selectedCustomer.balance);
                      }}
                      disabled={selectedCustomer.balance <= 0}
                    >
                      全部应收 ¥{selectedCustomer.balance.toFixed(2)}
                    </Button>
                    {selectedOrdersTotal > 0 && (
                      <Button
                        type="primary"
                        ghost
                        onClick={() => {
                          form.setFieldsValue({ amount: selectedOrdersTotal });
                          setCurrentReceiveAmount(selectedOrdersTotal);
                        }}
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
              label="收款方式"
              style={{ marginTop: 16 }}
            >
              <Select
                placeholder="请选择收款方式"
                allowClear
                options={[
                  { label: "对公转账收款", value: "corporate_transfer" },
                  { label: "私人账户收款", value: "private_account" },
                  { label: "扫码收款", value: "qr_code" },
                ]}
              />
            </Form.Item>
            {currentReceiveAmount !== null &&
              currentReceiveAmount !== undefined &&
              currentReceiveAmount > selectedCustomer.balance &&
              selectedCustomer.balance > 0 && (
                <Alert
                  message="超额收款提醒"
                  description={
                    <div>
                      <p>
                        您输入的收款金额{" "}
                        <Text strong>¥{currentReceiveAmount.toFixed(2)}</Text>{" "}
                        超过了应收余额{" "}
                        <Text strong>
                          ¥{selectedCustomer.balance.toFixed(2)}
                        </Text>
                      </p>
                      <p>
                        超出的{" "}
                        <Text type="warning" strong>
                          ¥
                          {(
                            currentReceiveAmount - selectedCustomer.balance
                          ).toFixed(2)}
                        </Text>{" "}
                        将作为该客户的预收款，可用于抵扣后续订单。
                      </p>
                    </div>
                  }
                  type="warning"
                  showIcon
                  icon={<WarningOutlined />}
                  style={{ marginBottom: 16 }}
                />
              )}
            <Form.Item name="remark" label="备注">
              <Input.TextArea rows={2} placeholder="收款备注（可选）" />
            </Form.Item>
          </Form>
        </>
      )}
    </Modal>
  );
}
