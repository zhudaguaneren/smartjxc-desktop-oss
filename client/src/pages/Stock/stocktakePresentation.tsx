import React from "react";
import { Tag } from "antd";
import Decimal from "decimal.js";
import dayjs from "dayjs";
import { STOCKTAKE_STATUS_LABELS } from "@shared/contracts/stocktake";
import type {
  StocktakeItemDto,
  StocktakeStatus,
} from "@shared/contracts/stocktake";

const statusColors: Record<StocktakeStatus, string> = {
  draft: "blue",
  pending: "gold",
  confirmed: "green",
  cancelled: "default",
};
export const formatTime = (value: string | null) =>
  value ? dayjs(value).format("YYYY-MM-DD HH:mm:ss") : "—";
export const statusTag = (status: StocktakeStatus) => (
  <Tag color={statusColors[status]}>{STOCKTAKE_STATUS_LABELS[status]}</Tag>
);
export const difference = (item: StocktakeItemDto) =>
  item.countedQty === null
    ? null
    : new Decimal(item.countedQty).minus(item.bookQty);
export const amount = (item: StocktakeItemDto, status?: StocktakeStatus) => {
  if (status === "confirmed")
    return item.differenceAmount !== null
      ? new Decimal(item.differenceAmount).toFixed(2)
      : "—";
  const qty = difference(item);
  return qty !== null && item.unitCost !== null
    ? qty.mul(item.unitCost).toFixed(2)
    : qty !== null
      ? "确认时计算"
      : "—";
};
