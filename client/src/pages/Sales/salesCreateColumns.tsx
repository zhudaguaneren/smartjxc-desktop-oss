import React from "react";
import {
  Button,
  Input,
  InputNumber,
  Space,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { DeleteOutlined } from "@ant-design/icons";
import QuickQuantity from "../../components/QuickQuantity";
import type { SalesCreateItem } from "./useSalesCreateItems";

const { Text } = Typography;

export const isInvalidSalesCreatePrice = (record: SalesCreateItem, allowExplicitZero = false) =>
  !Number.isFinite(record.price) ||
  record.price < 0 ||
  (record.price === 0 && (!allowExplicitZero || record.priceEntry !== "explicit-zero"));

type SalesCreateColumnsOptions = {
  disabled?: boolean;
  priceErrorMode?: "ordinary" | "legacy" | null;
  priceErrorIdPrefix?: string;
  updatePrice: (index: number, value: number | null, explicitZero?: boolean) => void;
  updateItem: <K extends "quantity" | "itemRemark">(
    index: number,
    field: K,
    value: SalesCreateItem[K],
  ) => void;
  removeItem: (index: number) => void;
};

export const buildSalesCreateColumns = ({
  disabled = false,
  priceErrorMode = null,
  priceErrorIdPrefix = "sales-create-price",
  updatePrice,
  updateItem,
  removeItem,
}: SalesCreateColumnsOptions): ColumnsType<SalesCreateItem> => [
  {
    title: "序号",
    width: 60,
    render: (_value: unknown, _record: SalesCreateItem, index: number) => index + 1,
  },
  {
    title: "商品名称",
    dataIndex: "name",
    width: 180,
    render: (name: string, record: SalesCreateItem) => (
      <Space direction="vertical" size={0}>
        <Text strong>{name}</Text>
        {record.stockQty !== undefined && (
          <Text
            type={record.stockQty > 0 ? "secondary" : "danger"}
            style={{ fontSize: 12 }}
          >
            当前库存: {record.stockQty} {record.unit}
          </Text>
        )}
      </Space>
    ),
  },
  {
    title: "规格",
    dataIndex: "spec",
    width: 100,
    render: (spec?: string) => <Text type="secondary">{spec || "-"}</Text>,
  },
  {
    title: "单位",
    dataIndex: "unit",
    width: 60,
    align: "center",
  },
  {
    title: "销售单价",
    dataIndex: "price",
    width: 140,
    render: (_value: number, record: SalesCreateItem, index: number) => {
      const invalid = priceErrorMode !== null && isInvalidSalesCreatePrice(record, priceErrorMode === "ordinary");
      return (
        <Space direction="vertical" size={0} style={{ width: "100%" }} data-product-price-id={record.productId}>
          <InputNumber
            aria-label={`${record.name}销售单价`}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${priceErrorIdPrefix}-${record.productId}` : undefined}
            status={invalid ? "error" : undefined}
            prefix="¥"
            value={record.priceEntry === "empty" ? null : record.price}
            onChange={(value) => updatePrice(index, value)}
            onInput={(text) => {
              // 输入相同数字时 InputNumber 不再发 onChange，但明确录入的零仍是赠品。
              if (/^0+(?:\.0*)?$/.test(text.trim())) updatePrice(index, 0, true);
            }}
            min={0}
            step={0.01}
            style={{ width: "100%" }}
            precision={2}
          />
          {invalid && (
            <Text type="danger" id={`${priceErrorIdPrefix}-${record.productId}`}>
              {record.priceEntry === "empty" ? "请输入销售单价" : "销售单价须大于 0"}
            </Text>
          )}
          {record.priceEntry !== "empty" && record.customerPriceValue !== undefined &&
            record.price === record.customerPriceValue && (
              <Tag
                color="gold"
                style={{ fontSize: 11, marginTop: 2, lineHeight: "18px" }}
              >
                专属价
              </Tag>
            )}
        </Space>
      );
    },
  },
  {
    title: "数量",
    dataIndex: "quantity",
    width: 180,
    render: (_value: number, record: SalesCreateItem, index: number) => (
      <QuickQuantity
        disabled={disabled}
        value={record.quantity}
        onChange={(value) => updateItem(index, "quantity", value)}
        min={1}
        presets={[1, 5, 10, 20, 50, 100]}
        showPresets
      />
    ),
  },
  {
    title: "金额",
    width: 100,
    render: (_value: unknown, record: SalesCreateItem) => (
      <Text strong style={{ color: "#52c41a" }}>
        ¥{(record.price * record.quantity).toFixed(2)}
      </Text>
    ),
  },
  {
    title: "备注",
    dataIndex: "itemRemark",
    width: 120,
    render: (
      _value: string | undefined,
      record: SalesCreateItem,
      index: number,
    ) => (
      <Input
        value={record.itemRemark || ""}
        onChange={(event) =>
          updateItem(index, "itemRemark", event.target.value)
        }
        placeholder="备注"
        size="small"
      />
    ),
  },
  {
    title: "操作",
    width: 60,
    align: "center",
    render: (_value: unknown, _record: SalesCreateItem, index: number) => (
      <Tooltip title="删除">
        <Button
          type="text"
          danger
          icon={<DeleteOutlined />}
          onClick={() => removeItem(index)}
        />
      </Tooltip>
    ),
  },
];
