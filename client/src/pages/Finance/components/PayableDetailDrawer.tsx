import React, { useEffect, useState } from "react";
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
  ShopOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  financeService,
  type FinanceLog,
  type PayableStats as SupplierStat,
} from "../../../services/finances";
import {
  purchaseService,
  type PurchaseOrder,
} from "../../../services/purchases";
import { clientLogger } from "../../../utils/logger";
import { resolvePayableOrderDueDate } from "../payableDueDates";

const { Text } = Typography;

interface Props {
  supplier: SupplierStat | null;
  canPay: boolean;
  onClose: () => void;
  onPay: (supplier: SupplierStat) => void;
}

export default function PayableDetailDrawer({
  supplier: detailSupplier,
  canPay,
  onClose,
  onPay,
}: Props) {
  const [supplierAllOrders, setSupplierAllOrders] = useState<PurchaseOrder[]>(
    [],
  );
  const [supplierLogs, setSupplierLogs] = useState<FinanceLog[]>([]);
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const detailLoading = loadedId !== detailSupplier?.id;
  useEffect(() => {
    let active = true;
    setLoadedId(null);
    setSupplierAllOrders([]);
    setSupplierLogs([]);
    if (detailSupplier) {
      const id = detailSupplier.id;
      void Promise.all([
        purchaseService
          .getPurchases({ supplierId: id, pageSize: 100 })
          .then((res) => {
            if (active && res.success && res.data)
              setSupplierAllOrders(res.data.list || []);
          })
          .catch((error) => {
            if (active) clientLogger.error("获取订单失败", error);
          }),
        financeService
          .getFinanceLogs({
            targetType: "supplier",
            targetId: id,
            pageSize: 50,
          })
          .then((res) => {
            if (active && res.success && res.data)
              setSupplierLogs(res.data.list || []);
          })
          .catch((error) => {
            if (active) clientLogger.error("获取付款记录失败", error);
          }),
      ]).finally(() => {
        if (active) setLoadedId(id);
      });
    }
    return () => {
      active = false;
    };
  }, [detailSupplier]);

  return (
    <Drawer
      title={
        <Space>
          <ShopOutlined style={{ color: "#722ed1" }} />
          <span>供应商应付详情 - {detailSupplier?.name}</span>
        </Space>
      }
      open={detailSupplier !== null}
      onClose={onClose}
      width={950}
    >
      {detailLoading ? (
        <div style={{ textAlign: "center", padding: 50 }}>加载中...</div>
      ) : (
        detailSupplier && (
          <>
            <Descriptions
              bordered
              size="small"
              column={2}
              style={{ marginBottom: 16 }}
            >
              <Descriptions.Item label="供应商编码">
                {detailSupplier.code || "-"}
              </Descriptions.Item>
              <Descriptions.Item label="供应商名称">
                {detailSupplier.name}
              </Descriptions.Item>
              <Descriptions.Item label="联系人">
                {detailSupplier.contact || "-"}
              </Descriptions.Item>
              <Descriptions.Item label="联系电话">
                {detailSupplier.phone || "-"}
              </Descriptions.Item>
              <Descriptions.Item label="采购总额">
                <Text strong>¥{detailSupplier.purchaseTotal.toFixed(2)}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="已付金额">
                <Text type="success" strong>
                  ¥{detailSupplier.paidTotal.toFixed(2)}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="退货金额">
                <Text type="warning" strong>
                  ¥{(detailSupplier.returnTotal || 0).toFixed(2)}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="应付余额">
                <Text
                  type={detailSupplier.balance > 0 ? "danger" : "success"}
                  strong
                  style={{ fontSize: 18 }}
                >
                  ¥{detailSupplier.balance.toFixed(2)}
                </Text>
                {detailSupplier.balance > 0 && canPay && (
                  <Button
                    type="primary"
                    danger
                    size="small"
                    style={{ marginLeft: 16 }}
                    icon={<DollarOutlined />}
                    onClick={() => {
                      onClose();
                      onPay(detailSupplier);
                    }}
                  >
                    去付款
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
                      <FileTextOutlined /> 采购订单
                    </span>
                  ),
                  children: (
                    <Table
                      dataSource={supplierAllOrders}
                      rowKey="id"
                      size="small"
                      pagination={false}
                      scroll={{ y: 300 }}
                      columns={[
                        {
                          title: "采购单号",
                          dataIndex: "orderNo",
                          width: 140,
                          render: (v: string, record: PurchaseOrder) => (
                            <Link to={`/purchase/${record.id}`}>{v}</Link>
                          ),
                        },
                        {
                          title: "应付日期",
                          dataIndex: "dueDate",
                          width: 140,
                          render: (_value: string, record: PurchaseOrder) => {
                            const resolvedDueDate = resolvePayableOrderDueDate(
                              {
                                createdAt: record.createdAt,
                                dueDate: record.dueDate ?? null,
                              },
                              detailSupplier.paymentTerms,
                            );

                            if (!resolvedDueDate) return "-";
                            const due = dayjs(resolvedDueDate);
                            const today = dayjs().startOf("day");
                            const diff = due.diff(today, "day");
                            let color: "success" | "warning" | "danger" =
                              "success";
                            let text = `${diff}天`;

                            if (diff < 0) {
                              color = "danger";
                              text = `逾期${Math.abs(diff)}天`;
                            } else if (diff === 0) {
                              color = "warning";
                              text = "今天到期";
                            }

                            return (
                              <Space direction="vertical" size={0}>
                                <Text>{due.format("YYYY-MM-DD")}</Text>
                                <Text type={color} style={{ fontSize: 12 }}>
                                  {text}
                                </Text>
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
                          title: "已付款",
                          dataIndex: "paidAmount",
                          width: 100,
                          align: "right" as const,
                          render: (v: number) => (
                            <Text type="success">
                              ¥{Number(v ?? 0).toFixed(2)}
                            </Text>
                          ),
                        },
                        {
                          title: "待付款",
                          width: 100,
                          align: "right" as const,
                          render: (_value: unknown, record: PurchaseOrder) => {
                            const pending =
                              Number(record.totalAmount) -
                              Number(record.paidAmount ?? 0);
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
                              pending: { color: "processing", text: "待入库" },
                              completed: { color: "success", text: "已完成" },
                              cancelled: { color: "error", text: "已取消" },
                              fully_returned: {
                                color: "warning",
                                text: "全部退货",
                              },
                              partially_returned: {
                                color: "orange",
                                text: "部分退货",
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
                      <HistoryOutlined /> 付款记录
                    </span>
                  ),
                  children: (
                    <Table
                      dataSource={supplierLogs}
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
                          render: (t: string) => {
                            const typeMap: Record<
                              string,
                              { color: string; text: string }
                            > = {
                              pay: { color: "red", text: "付款" },
                              payable: { color: "orange", text: "应付" },
                              receive: { color: "green", text: "收款" },
                              receivable: { color: "blue", text: "应收" },
                            };
                            const config = typeMap[t] || {
                              color: "default",
                              text: t,
                            };
                            return (
                              <Tag color={config.color}>{config.text}</Tag>
                            );
                          },
                        },
                        {
                          title: "金额",
                          dataIndex: "amount",
                          width: 100,
                          align: "right" as const,
                          render: (v: number) => {
                            const amount = Number(v);
                            if (amount < 0) {
                              return (
                                <Text type="warning" strong>
                                  ¥{amount.toFixed(2)}
                                </Text>
                              );
                            }
                            return (
                              <Text type="danger" strong>
                                -¥{amount.toFixed(2)}
                              </Text>
                            );
                          },
                        },
                        {
                          title: "关联单据",
                          width: 120,
                          render: (_value: unknown, record: FinanceLog) => {
                            if (!record.refType || !record.refId) return "-";
                            const refTypeMap: Record<string, string> = {
                              purchase_order: "采购单",
                              purchase_return: "采购退货",
                              sales_order: "销售单",
                              sales_return: "销售退货",
                              payable: "应付账款",
                            };
                            return `${refTypeMap[record.refType] || record.refType}#${record.refId}`;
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
