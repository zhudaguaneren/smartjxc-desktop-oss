import { useMemo } from "react";
import {
  Card,
  Row,
  Col,
  Statistic,
  Table,
  Typography,
  Empty,
  Alert,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import LazyEChart from "../../components/LazyEChart";
import type {
  PurchaseReportProductSupplierAnalysis,
  PurchaseReportSupplierBreakdownItem,
  PurchaseReportRecordItem,
} from "../../services/purchases";
import { REPORT_KPI_COLORS } from "../../constants/reportChartPalette";

const { Text } = Typography;
type SupplierBreakdownItem = PurchaseReportSupplierBreakdownItem;
type ProductPurchaseRecord = PurchaseReportRecordItem;

const PurchaseProductSupplierAnalysis = ({
  productSupplierAnalysis,
}: {
  productSupplierAnalysis: PurchaseReportProductSupplierAnalysis | null;
}) => {
  const supplierQtyPieOption = useMemo(
    () => ({
      tooltip: {
        trigger: "item",
        formatter: "{b}: {c}箱 ({d}%)",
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
          radius: ["35%", "68%"],
          center: ["38%", "50%"],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 4,
            borderColor: "#fff",
            borderWidth: 2,
          },
          label: {
            show: true,
            formatter: "{b}\\n{d}%",
            fontSize: 12,
          },
          data: (productSupplierAnalysis?.supplierBreakdown || []).map(
            (item) => ({
              name: item.supplierName,
              value: item.totalQty,
            }),
          ),
        },
      ],
    }),
    [productSupplierAnalysis],
  );

  const supplierBreakdownColumns: ColumnsType<SupplierBreakdownItem> = [
    {
      title: "供应商",
      dataIndex: "supplierName",
      width: 160,
      ellipsis: true,
    },
    {
      title: "数量(箱)",
      dataIndex: "totalQty",
      width: 100,
      align: "right" as const,
      render: (v: number) => <Text strong>{v}</Text>,
    },
    {
      title: "占比",
      dataIndex: "ratioPct",
      width: 90,
      align: "right" as const,
      render: (v: number) => (
        <Text type="secondary">{Number(v).toFixed(2)}%</Text>
      ),
    },
    {
      title: "加权均价",
      dataIndex: "weightedAvgPrice",
      width: 120,
      align: "right" as const,
      render: (v: number) => <Text>¥{Number(v).toFixed(2)}</Text>,
    },
    {
      title: "最低价",
      dataIndex: "minPrice",
      width: 100,
      align: "right" as const,
      render: (v: number) => <Text>¥{Number(v).toFixed(2)}</Text>,
    },
    {
      title: "最高价",
      dataIndex: "maxPrice",
      width: 100,
      align: "right" as const,
      render: (v: number) => <Text>¥{Number(v).toFixed(2)}</Text>,
    },
    {
      title: "采购次数",
      dataIndex: "purchaseTimes",
      width: 100,
      align: "right" as const,
    },
  ];

  const purchaseRecordsColumns: ColumnsType<ProductPurchaseRecord> = [
    {
      title: "日期",
      dataIndex: "date",
      width: 110,
    },
    {
      title: "单号",
      dataIndex: "orderNo",
      width: 170,
    },
    {
      title: "供应商",
      dataIndex: "supplierName",
      width: 160,
      ellipsis: true,
    },
    {
      title: "数量(箱)",
      dataIndex: "quantity",
      width: 90,
      align: "right" as const,
    },
    {
      title: "单价",
      dataIndex: "price",
      width: 100,
      align: "right" as const,
      render: (v: number) => <Text>¥{Number(v).toFixed(2)}</Text>,
    },
    {
      title: "金额",
      dataIndex: "amount",
      width: 120,
      align: "right" as const,
      render: (v: number) => <Text strong>¥{Number(v).toLocaleString()}</Text>,
    },
  ];

  return (
    <Card
      title={`单品供应商分析${productSupplierAnalysis?.productName ? `（${productSupplierAnalysis.productName}）` : ""}`}
      style={{ marginBottom: 24 }}
    >
      {productSupplierAnalysis ? (
        <>
          <Row gutter={16} style={{ marginBottom: 16 }}>
            <Col span={8}>
              <Card size="small">
                <Statistic
                  title="总采购数量"
                  value={productSupplierAnalysis.totalQuantity}
                  suffix="箱"
                  valueStyle={{ color: REPORT_KPI_COLORS.primary }}
                />
              </Card>
            </Col>
            <Col span={16}>
              <Alert
                type={
                  productSupplierAnalysis.priceComparison.isDifferent
                    ? "warning"
                    : "success"
                }
                showIcon
                message={
                  productSupplierAnalysis.priceComparison.isDifferent
                    ? "该商品在不同供应商存在价格差异"
                    : "该商品各供应商采购价一致"
                }
                description={`最低价 ¥${productSupplierAnalysis.priceComparison.minPrice.toFixed(2)}，最高价 ¥${productSupplierAnalysis.priceComparison.maxPrice.toFixed(2)}，价差 ¥${productSupplierAnalysis.priceComparison.spread.toFixed(2)}`}
              />
            </Col>
          </Row>
          <Row gutter={24} style={{ marginBottom: 16 }}>
            <Col span={10}>
              {productSupplierAnalysis.supplierBreakdown.length > 0 ? (
                <LazyEChart
                  option={supplierQtyPieOption}
                  style={{ height: 320 }}
                  notMerge={true}
                />
              ) : (
                <Empty
                  description="暂无供应商分布数据"
                  style={{ padding: 40 }}
                />
              )}
            </Col>
            <Col span={14}>
              <Table
                columns={supplierBreakdownColumns}
                dataSource={productSupplierAnalysis.supplierBreakdown}
                rowKey="supplierName"
                pagination={false}
                size="small"
                scroll={{ x: 760 }}
              />
            </Col>
          </Row>
          <Table
            columns={purchaseRecordsColumns}
            dataSource={productSupplierAnalysis.purchaseRecords}
            rowKey={(record) =>
              `${record.orderNo}-${record.supplierName}-${record.date}-${record.price}`
            }
            size="small"
            scroll={{ x: 820, y: 280 }}
            pagination={{ pageSize: 10, showSizeChanger: false }}
          />
        </>
      ) : (
        <Empty
          description="请先选择商品，或使用默认TOP1商品分析"
          style={{ padding: 60 }}
        />
      )}
    </Card>
  );
};

export default PurchaseProductSupplierAnalysis;
