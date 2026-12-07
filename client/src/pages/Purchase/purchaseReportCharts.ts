import type { Dayjs } from "dayjs";
import type {
  PurchaseReportTrendItem,
  PurchaseReportPriceTrendItem,
  PurchaseReportQuantityTrendItem,
  PurchaseReportTopProduct,
} from "../../services/purchases";
import {
  REPORT_CHART_SERIES_COLORS,
  REPORT_KPI_COLORS,
} from "../../constants/reportChartPalette";

type TooltipAxisParam = { axisValue?: string };

export const buildPurchaseReportDateAxis = (
  dateRange: [Dayjs, Dayjs],
): string[] => {
  const [start, end] = dateRange;
  return Array.from(
    { length: Math.max(end.diff(start, "day") + 1, 0) },
    (_, index) => start.add(index, "day").format("YYYY-MM-DD"),
  );
};

// 采购趋势图配置
export const buildPurchaseTrendOption = (
  trendData: PurchaseReportTrendItem[],
  chartType: "bar" | "line",
  dateAxis: string[],
) => {
  const suppliers = Array.from(
    new Set(trendData.map((item) => item.supplierName)),
  );

  // 每个供应商补齐日期轴，缺失日期按零处理。
  const series = suppliers.map((supplier) => {
    return {
      name: supplier,
      type: chartType,
      stack: "total", // 同日供应商金额堆叠。
      emphasis: { focus: "series" },
      data: dateAxis.map((date) => {
        const item = trendData.find(
          (d) => d.date === date && d.supplierName === supplier,
        );
        return item ? item.amount : 0;
      }),
      itemStyle: { borderRadius: [0, 0, 0, 0] }, // 堆叠柱保持直角。
    };
  });

  return {
    color: REPORT_CHART_SERIES_COLORS,
    title: {
      text: "采购趋势",
      left: "center",
      textStyle: { fontSize: 16 },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
    },
    legend: {
      data: suppliers,
      top: 30,
      type: "scroll",
    },
    xAxis: {
      type: "category",
      data: dateAxis.map((date) => date.substring(5)), // 仅显示月日。
      axisLabel: {
        rotate: dateAxis.length > 15 ? 45 : 0,
      },
      axisTick: { alignWithLabel: true },
    },
    yAxis: {
      type: "value",
      axisLabel: {
        formatter: (value: number) =>
          value >= 10000 ? `${(value / 10000).toFixed(1)}万` : value.toString(),
      },
      splitLine: { lineStyle: { type: "dashed" } },
    },
    series: series.length > 0 ? series : [{ type: chartType, data: [] }], // 保留无数据时的图表结构。
    grid: {
      left: 60,
      right: 20,
      bottom: dateAxis.length > 15 ? 80 : 40,
      top: 80,
    },
    dataZoom:
      dateAxis.length > 30
        ? [
            { type: "inside", start: 0, end: 100 },
            { type: "slider", start: 0, end: 100, height: 20, bottom: 10 },
          ]
        : undefined,
  };
};

// 单个商品采购单价趋势图
export const buildPurchasePriceTrendOption = (
  productPriceTrend: PurchaseReportPriceTrendItem[],
  dateAxis: string[],
) => {
  const trendMap = new Map(productPriceTrend.map((item) => [item.date, item]));
  return {
    tooltip: {
      trigger: "axis",
      formatter: (params: TooltipAxisParam[]) => {
        const dateLabel =
          typeof params?.[0]?.axisValue === "string" ? params[0].axisValue : "";
        const point = trendMap.get(dateLabel);
        if (!point) {
          return `${dateLabel?.substring?.(5) || dateLabel}<br/>平均采购价：¥0`;
        }
        return `${dateLabel.substring(5)}<br/>平均采购价：¥${point.avgPrice.toFixed(2)}<br/>最低价：¥${point.minPrice.toFixed(2)}<br/>最高价：¥${point.maxPrice.toFixed(2)}`;
      },
    },
    xAxis: {
      type: "category",
      data: dateAxis,
      axisLabel: {
        formatter: (value: string) => value.substring(5),
        rotate: dateAxis.length > 15 ? 45 : 0,
      },
    },
    yAxis: {
      type: "value",
      name: "单价",
      axisLabel: {
        formatter: (value: number) => `¥${value}`,
      },
      splitLine: { lineStyle: { type: "dashed" } },
    },
    series: [
      {
        name: "平均采购价",
        type: "line",
        smooth: true,
        data: dateAxis.map((date) => Number(trendMap.get(date)?.avgPrice || 0)),
        lineStyle: { width: 3, color: REPORT_KPI_COLORS.warning },
        itemStyle: { color: REPORT_KPI_COLORS.warning },
      },
    ],
    grid: {
      left: 50,
      right: 20,
      bottom: dateAxis.length > 15 ? 70 : 40,
      top: 30,
    },
    dataZoom:
      dateAxis.length > 30
        ? [
            { type: "inside", start: 0, end: 100 },
            { type: "slider", start: 0, end: 100, height: 16, bottom: 8 },
          ]
        : undefined,
  };
};

// 单个商品采购数量趋势图
export const buildPurchaseQuantityTrendOption = (
  productQuantityTrend: PurchaseReportQuantityTrendItem[],
  dateAxis: string[],
) => {
  const trendMap = new Map(
    productQuantityTrend.map((item) => [item.date, item]),
  );
  return {
    color: REPORT_CHART_SERIES_COLORS,
    tooltip: { trigger: "axis" },
    legend: {
      data: ["采购数量", "采购金额"],
      top: 0,
    },
    xAxis: {
      type: "category",
      data: dateAxis,
      axisLabel: {
        formatter: (value: string) => value.substring(5),
        rotate: dateAxis.length > 15 ? 45 : 0,
      },
    },
    yAxis: [
      {
        type: "value",
        name: "数量",
        splitLine: { lineStyle: { type: "dashed" } },
      },
      {
        type: "value",
        name: "金额",
        axisLabel: {
          formatter: (value: number) =>
            value >= 10000
              ? `${(value / 10000).toFixed(1)}万`
              : value.toString(),
        },
      },
    ],
    series: [
      {
        name: "采购数量",
        type: "bar",
        data: dateAxis.map((date) => Number(trendMap.get(date)?.quantity || 0)),
        itemStyle: { color: REPORT_KPI_COLORS.primary },
      },
      {
        name: "采购金额",
        type: "line",
        yAxisIndex: 1,
        smooth: true,
        data: dateAxis.map((date) => Number(trendMap.get(date)?.amount || 0)),
        lineStyle: { width: 2, color: REPORT_KPI_COLORS.success },
        itemStyle: { color: REPORT_KPI_COLORS.success },
      },
    ],
    grid: {
      left: 50,
      right: 60,
      bottom: dateAxis.length > 15 ? 70 : 40,
      top: 50,
    },
    dataZoom:
      dateAxis.length > 30
        ? [
            { type: "inside", start: 0, end: 100 },
            { type: "slider", start: 0, end: 100, height: 16, bottom: 8 },
          ]
        : undefined,
  };
};

// 采购商品饼图配置
export const buildPurchaseProductsPieOption = (
  topProducts: PurchaseReportTopProduct[],
) => ({
  color: REPORT_CHART_SERIES_COLORS,
  title: {
    text: "采购额占比",
    left: "center",
    textStyle: { fontSize: 14 },
  },
  tooltip: {
    trigger: "item",
    formatter: "{b}: ¥{c} ({d}%)",
  },
  legend: {
    type: "scroll",
    orient: "vertical",
    right: 10,
    top: 20,
    bottom: 20,
  },
  series: [
    {
      type: "pie",
      radius: ["40%", "70%"],
      center: ["40%", "50%"],
      avoidLabelOverlap: false,
      itemStyle: {
        borderRadius: 4,
        borderColor: "#fff",
        borderWidth: 2,
      },
      label: { show: false },
      emphasis: {
        label: { show: true, fontSize: 14, fontWeight: "bold" },
      },
      labelLine: { show: false },
      data: topProducts.slice(0, 10).map((p) => ({
        name: p.name,
        value: Number(p.total_amount).toFixed(2),
      })),
    },
  ],
});
