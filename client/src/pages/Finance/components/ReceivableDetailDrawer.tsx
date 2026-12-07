import React from 'react';
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Button,
  Descriptions,
  Drawer,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import {
  DollarOutlined,
  FileTextOutlined,
  HistoryOutlined,
  UserOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  financeService,
  type FinanceLog,
  type ReceivableStats as CustomerStat,
} from "../../../services/finances";
import { salesService, type SalesOrder } from "../../../services/sales";
import { clientLogger } from "../../../utils/logger";

const { Text } = Typography;

interface Props {
  customer: CustomerStat | null;
  canReceive: boolean;
  onClose: () => void;
  onReceive: (customer: CustomerStat) => void;
}

export default function ReceivableDetailDrawer({
  customer: detailCustomer,
  canReceive,
  onClose,
  onReceive,
}: Props) {
  const [customerAllOrders, setCustomerAllOrders] = useState<SalesOrder[]>([]);
  const [customerLogs, setCustomerLogs] = useState<FinanceLog[]>([]);
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const detailLoading = loadedId !== detailCustomer?.id;
  useEffect(() => {
    let active = true;
    setLoadedId(null);
    setCustomerAllOrders([]);
    setCustomerLogs([]);
    if (detailCustomer) {
      const id = detailCustomer.id;
      void Promise.all([
        salesService
          .getSalesOrders({ customerId: id, pageSize: 100 })
          .then((res) => {
            if (active && res.success && res.data)
              setCustomerAllOrders(res.data.list || []);
          })
          .catch((error) => {
            if (active) clientLogger.error("获取订单失败", error);
          }),
        financeService
          .getFinanceLogs({
            targetType: "customer",
            targetId: id,
            pageSize: 50,
          })
          .then((res) => {
            if (active && res.success && res.data)
              setCustomerLogs(res.data.list || []);
          })
          .catch((error) => {
            if (active) clientLogger.error("获取收款记录失败", error);
          }),
      ]).finally(() => {
        if (active) setLoadedId(id);
      });
    }
    return () => {
      active = false;
    };
  }, [detailCustomer]);

  return (
    <Drawer
      title={
        <Space>
          <UserOutlined style={{ color: "#1890ff" }} />
          <span>
            客户应收详情 - {detailCustomer?.shortName || detailCustomer?.name}
          </span>
        </Space>
      }
      open={detailCustomer !== null}
      onClose={onClose}
      width={950}
    >
      {detailLoading ? (
        <div style={{ textAlign: "center", padding: 50 }}>加载中...</div>
      ) : (
        detailCustomer && (
          <>
            <Descriptions
              bordered
              size="small"
              column={2}
              style={{ marginBottom: 16 }}
            >
              <Descriptions.Item label="客户编码">
                {detailCustomer.code || "-"}
              </Descriptions.Item>
              <Descriptions.Item label="客户名称">
                {detailCustomer.shortName || detailCustomer.name}
              </Descriptions.Item>
              <Descriptions.Item label="联系人">
                {detailCustomer.contact || "-"}
              </Descriptions.Item>
              <Descriptions.Item label="联系电话">
                {detailCustomer.phone || "-"}
              </Descriptions.Item>
              <Descriptions.Item label="销售总额">
                <Text strong>¥{detailCustomer.salesTotal.toFixed(2)}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="已收金额">
                <Text type="success" strong>
                  ¥{detailCustomer.receivedTotal.toFixed(2)}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="应收余额" span={2}>
                <Text
                  type={detailCustomer.balance > 0 ? "danger" : "success"}
                  strong
                  style={{ fontSize: 18 }}
                >
                  ¥{detailCustomer.balance.toFixed(2)}
                </Text>
                {detailCustomer.balance > 0 && canReceive && (
                  <Button
                    type="primary"
                    size="small"
                    style={{ marginLeft: 16 }}
                    icon={<DollarOutlined />}
                    onClick={() => {
                      onClose();
                      onReceive(detailCustomer);
                    }}
                  >
                    去收款
                  </Button>
                )}
              </Descriptions.Item>
            </Descriptions>

            <Tabs
              defaultActiveKey="orders"
              items={[
                {
                  key: "orders",
                  label: (
                    <span>
                      <FileTextOutlined /> 销售订单
                    </span>
                  ),
                  children: (
                    <Table
                      dataSource={customerAllOrders}
                      rowKey="id"
                      size="small"
                      pagination={false}
                      scroll={{ y: 300 }}
                      columns={[
                        {
                          title: "销售单号",
                          dataIndex: "orderNo",
                          width: 140,
                          render: (v: string, record: SalesOrder) => (
                            <Text copyable={{ text: v }}>
                              <Link to={`/sales/${record.id}`}>{v}</Link>
                            </Text>
                          ),
                        },
                        {
                          title: "应收日期",
                          dataIndex: "dueDate",
                          width: 140,
                          render: (v: string, record: SalesOrder) => {
                            if (!v) return <Text type="secondary">-</Text>;
                            const dueDate = dayjs(v);
                            const today = dayjs().startOf("day");
                            const diff = dueDate.diff(today, "day");
                            const pending =
                              Number(record.totalAmount) -
                              Number(record.receivedAmount ?? 0);

                            if (pending <= 0)
                              return <Text type="secondary">已结清</Text>;

                            let color = "success";
                            let tagText = "";

                            if (diff < 0) {
                              color = "error";
                              tagText = `逾期${Math.abs(diff)}天`;
                            } else if (diff === 0) {
                              color = "warning";
                              tagText = "今天到期";
                            } else if (diff <= 7) {
                              color = "warning";
                              tagText = `${diff}天后`;
                            } else {
                              tagText = `${diff}天后`;
                            }

                            return (
                              <Space direction="vertical" size={2}>
                                <Text style={{ fontSize: 12 }}>
                                  {dueDate.format("YYYY-MM-DD")}
                                </Text>
                                <Tag
                                  color={color}
                                  style={{ margin: 0, fontSize: 11 }}
                                >
                                  {tagText}
                                </Tag>
                              </Space>
                            );
                          },
                        },
                        {
                          title: "订单金额",
                          dataIndex: "totalAmount",
                          width: 100,
                          align: "right" as const,
                          render: (v: number) => `¥${Number(v).toFixed(2)}`,
                        },
                        {
                          title: "已收款",
                          dataIndex: "receivedAmount",
                          width: 100,
                          align: "right" as const,
                          render: (v: number) => (
                            <Text type="success">
                              ¥{Number(v || 0).toFixed(2)}
                            </Text>
                          ),
                        },
                        {
                          title: "待收款",
                          width: 100,
                          align: "right" as const,
                          render: (_value: unknown, record: SalesOrder) => {
                            const pending =
                              Number(record.totalAmount) -
                              Number(record.receivedAmount || 0);
                            return pending > 0 ? (
                              <Text type="danger">¥{pending.toFixed(2)}</Text>
                            ) : (
                              <Text type="success">¥0.00</Text>
                            );
                          },
                        },
                        {
                          title: "状态",
                          dataIndex: "status",
                          width: 80,
                          render: (s: string) => {
                            const map: Record<
                              string,
                              { color: string; text: string }
                            > = {
                              draft: { color: "default", text: "草稿" },
                              in_progress: { color: "cyan", text: "进行中" },
                              completed: { color: "success", text: "已完成" },
                              cancelled: { color: "error", text: "已取消" },
                              partially_returned: {
                                color: "warning",
                                text: "部分退货",
                              },
                              fully_returned: {
                                color: "error",
                                text: "全部退货",
                              },
                            };
                            const config = map[s] || {
                              color: "default",
                              text: s,
                            };
                            return (
                              <Tag color={config.color}>{config.text}</Tag>
                            );
                          },
                        },
                        {
                          title: "创建时间",
                          dataIndex: "createdAt",
                          width: 180,
                          render: (v: string) =>
                            dayjs(v).format("YYYY-MM-DD HH:mm"),
                        },
                      ]}
                    />
                  ),
                },
                {
                  key: "logs",
                  label: (
                    <span>
                      <HistoryOutlined /> 收款记录
                    </span>
                  ),
                  children: (
                    <Table
                      dataSource={customerLogs}
                      rowKey="id"
                      size="small"
                      pagination={false}
                      scroll={{ y: 300 }}
                      columns={[
                        {
                          title: "流水号",
                          dataIndex: "id",
                          width: 80,
                          render: (v: number) => `#${v}`,
                        },
                        {
                          title: "类型",
                          dataIndex: "type",
                          width: 80,
                          render: (t: string) => (
                            <Tag color={t === "receive" ? "green" : "blue"}>
                              {t === "receive" ? "收款" : "其他"}
                            </Tag>
                          ),
                        },
                        {
                          title: "方式",
                          dataIndex: "paymentMethod",
                          width: 100,
                          render: (v: string) => {
                            const map: Record<string, string> = {
                              corporate_transfer: "对公转账",
                              private_account: "私人账户",
                              qr_code: "扫码",
                            };
                            return v ? <Tag>{map[v] || v}</Tag> : "-";
                          },
                        },
                        {
                          title: "金额",
                          dataIndex: "amount",
                          width: 100,
                          align: "right" as const,
                          render: (v: number) => (
                            <Text type="success" strong>
                              +¥{Number(v).toFixed(2)}
                            </Text>
                          ),
                        },
                        {
                          title: "关联单据",
                          width: 120,
                          render: (_value: unknown, record: FinanceLog) => {
                            if (!record.refType || !record.refId) return "-";
                            const map: Record<string, string> = {
                              sales_order: "销售单",
                              purchase_order: "采购单",
                              sales_return: "销售退货",
                              purchase_return: "采购退货",
                            };
                            return `${map[record.refType] || record.refType}#${record.refId}`;
                          },
                        },
                        {
                          title: "备注",
                          dataIndex: "remark",
                          ellipsis: true,
                          render: (v: string) => v || "-",
                        },
                        {
                          title: "时间",
                          dataIndex: "createdAt",
                          width: 150,
                          render: (v: string) =>
                            dayjs(v).format("YYYY-MM-DD HH:mm"),
                        },
                      ]}
                    />
                  ),
                },
              ]}
            />
          </>
        )
      )}
    </Drawer>
  );
}
