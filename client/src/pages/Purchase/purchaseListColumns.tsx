import React from "react";
import {
  Button,
  Dropdown,
  Space,
  Tag,
  Tooltip,
  Typography,
  type MenuProps,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { EyeOutlined, MoreOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import type { PurchaseItem, PurchaseOrder } from "../../services/purchases";
import { PURCHASE_ORDER_STATUS_CONFIG } from "../../constants/order-status";
const { Text } = Typography;
const statusConfig = PURCHASE_ORDER_STATUS_CONFIG;

const formatAmount = (value: number) =>
  `¥${Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const renderPurchaseStatusTag = (status: string) => {
  const config = statusConfig[status] || { text: status, color: "default" };
  const badgeClassMap: Record<string, string | undefined> = {
    success: "pill-badge-success",
    warning: "pill-badge-warning",
    error: "pill-badge-error",
  };
  const badgeClass = badgeClassMap[config.color];

  if (badgeClass) {
    return <Tag className={`pill-badge ${badgeClass}`}>{config.text}</Tag>;
  }

  return <Tag color={config.color}>{config.text}</Tag>;
};

interface PurchaseListColumnOptions {
  getActionMenuItems: (
    record: PurchaseOrder,
  ) => NonNullable<MenuProps["items"]>;
  navigateToPurchaseDetail: (id: number) => void;
  isLocked: (id: number) => boolean;
  isRunning: (id: number) => boolean;
  statusFilter: string | undefined;
  createdAtSort: 'ascend' | 'descend';
}
export function buildPurchaseListColumns({
  getActionMenuItems,
  isLocked,
  isRunning,
  navigateToPurchaseDetail,
  statusFilter,
  createdAtSort,
}: PurchaseListColumnOptions): ColumnsType<PurchaseOrder> {
  return [
    {
      title: "采购单号",
      dataIndex: "orderNo",
      key: "orderNo",
      width: 180,
      ellipsis: true,
      render: (orderNo: string, record: PurchaseOrder) => (
        <Tooltip title={orderNo}>
          <Button
            type="link"
            onClick={() => navigateToPurchaseDetail(record.id)}
            style={{ padding: 0 }}
          >
            {orderNo}
          </Button>
        </Tooltip>
      ),
    },
    {
      title: "供应商",
      dataIndex: "items",
      key: "suppliers",
      width: 220,
      render: (items: PurchaseItem[] | undefined, record: PurchaseOrder) => {
        let names: string[] = [];

        if (
          Array.isArray(record.supplierNames) &&
          record.supplierNames.length > 0
        ) {
          names = record.supplierNames;
        } else {
          const suppliers = new Map<number, string>();
          if (record.supplier)
            suppliers.set(record.supplier.id, record.supplier.name);
          if (record.purchaseSupplier)
            suppliers.set(
              record.purchaseSupplier.id,
              record.purchaseSupplier.name,
            );
          if (items && items.length > 0) {
            items.forEach((item) => {
              if (item.supplier)
                suppliers.set(item.supplier.id, item.supplier.name);
            });
          }
          names = Array.from(suppliers.values());
        }

        if (!names.length) return <Text type="secondary">-</Text>;

        return (
          <div>
            {names.map((name) => (
              <Tooltip key={name} title={name}>
                <Tag style={{ marginBottom: 4 }}>{name}</Tag>
              </Tooltip>
            ))}
          </div>
        );
      },
    },
    {
      title: "总金额",
      dataIndex: "totalAmount",
      key: "totalAmount",
      width: 130,
      align: "right" as const,
      render: (value: number) => (
        <Text strong>{formatAmount(Number(value))}</Text>
      ),
    },
    {
      title: "付款状态",
      dataIndex: "paidAmount",
      key: "paidAmount",
      width: 150,
      align: "right" as const,
      render: (paidAmount: number, record: PurchaseOrder) => {
        const totalAmount = Number(record.totalAmount);
        const paid = Number(paidAmount);
        const unpaid = totalAmount - paid;
        const percent =
          totalAmount > 0 ? Math.round((paid / totalAmount) * 100) : 0;

        if (paid >= totalAmount) {
          return (
            <Space
              direction="vertical"
              size={0}
              style={{ display: "flex", alignItems: "flex-end" }}
            >
              <Tag className="pill-badge pill-badge-success">已付清</Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>
                已付 {formatAmount(paid)}
              </Text>
            </Space>
          );
        }

        if (paid > 0) {
          return (
            <Space
              direction="vertical"
              size={0}
              style={{ display: "flex", alignItems: "flex-end" }}
            >
              <Tag className="pill-badge pill-badge-warning">
                已付 {percent}%
              </Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>
                待付 {formatAmount(unpaid)}
              </Text>
            </Space>
          );
        }

        return (
          <Space
            direction="vertical"
            size={0}
            style={{ display: "flex", alignItems: "flex-end" }}
          >
            <Tag>未付款</Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>
              待付 {formatAmount(totalAmount)}
            </Text>
          </Space>
        );
      },
    },
    {
      title: "状态",
      dataIndex: "status",
      key: "status",
      width: 112,
      filters: Object.entries(statusConfig).map(([key, { text }]) => ({
        text,
        value: key,
      })),
      filterMultiple: false,
      filteredValue: statusFilter ? [statusFilter] : null,
      render: (status: string) => renderPurchaseStatusTag(status),
    },
    {
      title: "制单人员",
      dataIndex: "creator",
      key: "creator",
      width: 140,
      render: (creator: PurchaseOrder["creator"]) => {
        const primary = creator?.realName || creator?.username || "-";
        const secondary =
          creator?.realName &&
          creator?.username &&
          creator.realName !== creator.username
            ? creator.username
            : "";

        return (
          <Space direction="vertical" size={0}>
            <span>{primary}</span>
            {secondary ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {secondary}
              </Text>
            ) : null}
          </Space>
        );
      },
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 190,
      render: (value: string) => dayjs(value).format("YYYY-MM-DD HH:mm:ss"),
      sorter: true,
      sortOrder: createdAtSort,
      sortDirections: ['ascend', 'descend', 'ascend'],
    },
    {
      title: "操作",
      key: "action",
      width: 120,
      fixed: "right" as const,
      render: (_value: unknown, record: PurchaseOrder) => (
        <Space>
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => navigateToPurchaseDetail(record.id)}
          >
            详情
          </Button>
          {getActionMenuItems(record).length > 1 && (
            <Dropdown
              menu={{ items: getActionMenuItems(record) }}
              trigger={["click"]}
            >
              <Button
                type="text"
                size="small"
                aria-label={`更多操作 ${record.orderNo}`}
                icon={<MoreOutlined />}
                loading={isRunning(record.id)}
                disabled={isLocked(record.id)}
              />
            </Dropdown>
          )}
        </Space>
      ),
    },
  ];
}
