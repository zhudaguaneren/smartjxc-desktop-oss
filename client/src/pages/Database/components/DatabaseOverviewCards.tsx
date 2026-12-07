import dayjs from "dayjs";
import { Card, Col, Row } from "antd";
import {
  AppstoreOutlined,
  BarChartOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  DollarOutlined,
  SettingOutlined,
  ShoppingCartOutlined,
  ShoppingOutlined,
  TeamOutlined,
  UserOutlined,
  WarningOutlined,
} from "@ant-design/icons";

import type { Overview } from "../types";

type Props = {
  overview: Overview | null;
};

export default function DatabaseOverviewCards({ overview }: Props) {
  const statsConfig = [
    {
      key: "products",
      summaryTone: "info",
      label: "商品",
      value: overview?.statistics.productCount || 0,
      icon: <ShoppingOutlined />,
      colorClass: "stat-item-icon-products",
    },
    {
      key: "categories",
      summaryTone: "neutral",
      label: "分类",
      value: overview?.statistics.categoryCount || 0,
      icon: <AppstoreOutlined />,
      colorClass: "stat-item-icon-categories",
    },
    {
      key: "suppliers",
      summaryTone: "neutral",
      label: "供应商",
      value: overview?.statistics.supplierCount || 0,
      icon: <TeamOutlined />,
      colorClass: "stat-item-icon-suppliers",
    },
    {
      key: "customers",
      summaryTone: "info",
      label: "客户",
      value: overview?.statistics.customerCount || 0,
      icon: <UserOutlined />,
      colorClass: "stat-item-icon-customers",
    },
    {
      key: "purchases",
      summaryTone: "info",
      label: "采购单",
      value: overview?.statistics.purchaseCount || 0,
      icon: <ShoppingCartOutlined />,
      colorClass: "stat-item-icon-purchases",
    },
    {
      key: "sales",
      summaryTone: "info",
      label: "销售单",
      value: overview?.statistics.salesCount || 0,
      icon: <DollarOutlined />,
      colorClass: "stat-item-icon-sales",
    },
  ];

  return (
    <>
      <Row gutter={16} className="status-cards-section">
        <Col xs={12} sm={12} md={6}>
          <Card className="status-card status-card-normal refined-summary-stat"
            data-summary-tone={overview ? overview.databaseStatus === "normal" ? "success" : "danger" : "neutral"}>
            <div className="status-card-content">
              <div className="status-card-icon refined-summary-icon">
                {overview?.databaseStatus === "normal" ? (
                  <CheckCircleOutlined />
                ) : (
                  <WarningOutlined />
                )}
              </div>
              <div className="status-card-info">
                <div className="status-card-title refined-summary-label">数据库状态</div>
                <div className="status-card-value refined-summary-value">
                  {overview?.databaseStatus === "normal" ? "正常" : "异常"}
                </div>
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} md={6}>
          <Card className="status-card status-card-backup refined-summary-stat"
            data-summary-tone={overview?.backup.lastBackup ? "neutral" : "warning"}>
            <div className="status-card-content">
              <div className="status-card-icon refined-summary-icon">
                <ClockCircleOutlined />
              </div>
              <div className="status-card-info">
                <div className="status-card-title refined-summary-label">上次备份</div>
                <div className="status-card-value refined-summary-value">
                  {overview?.backup.lastBackup
                    ? dayjs(overview.backup.lastBackup.createdAt).fromNow()
                    : "从未备份"}
                </div>
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} md={6}>
          <Card className="status-card status-card-count refined-summary-stat" data-summary-tone="info">
            <div className="status-card-content">
              <div className="status-card-icon refined-summary-icon">
                <DatabaseOutlined />
              </div>
              <div className="status-card-info">
                <div className="status-card-title refined-summary-label">备份数量</div>
                <div className="status-card-value refined-summary-value">
                  {overview?.backup.backupCount || 0}
                  <span className="status-unit refined-summary-note">个</span>
                </div>
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={12} md={6}>
          <Card className="status-card status-card-auto refined-summary-stat"
            data-summary-tone={overview?.autoBackupSettings.enabled ? "success" : "neutral"}>
            <div className="status-card-content">
              <div className="status-card-icon refined-summary-icon">
                <SettingOutlined />
              </div>
              <div className="status-card-info">
                <div className="status-card-title refined-summary-label">自动备份</div>
                <div className="status-card-value refined-summary-value">
                  {overview?.autoBackupSettings.enabled ? "已开启" : "已关闭"}
                </div>
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      <Card className="data-stats-card data-stats-section">
        <div className="data-stats-title">
          <BarChartOutlined />
          数据统计
        </div>
        <div className="stats-grid">
          {statsConfig.map((item) => (
            <div key={item.key} className="stat-item refined-summary-stat" data-summary-tone={item.summaryTone}>
              <div className={`stat-item-icon ${item.colorClass} refined-summary-icon`}>
                {item.icon}
              </div>
              <div className="stat-item-value refined-summary-value">{item.value}</div>
              <div className="stat-item-label refined-summary-label">{item.label}</div>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
