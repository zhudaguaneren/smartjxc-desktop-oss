import React from "react";
import { Button, Empty, Spin, Tag } from "antd";
import {
  EditOutlined,
  FolderOutlined,
  PlusOutlined,
  ShopOutlined,
} from "@ant-design/icons";
import type { Supplier } from "../../services/suppliers";

const paymentMethodOptions = [
  { label: "对公转账", value: "public_transfer" },
  { label: "对私转账", value: "private_transfer" },
  { label: "信用卡支付", value: "credit_card" },
];

const paymentMethodLabelMap = paymentMethodOptions.reduce<
  Record<string, string>
>((accumulator, option) => {
  accumulator[option.value] = option.label;
  return accumulator;
}, {});

type SupplierOverviewProps = {
  supplier: Supplier | null;
  categories: Array<{ id: number; name: string }>;
  productCount: number;
  boundProductCount: number;
  loading: boolean;
  onEdit: (supplier: Supplier) => Promise<void>;
  onAdd: () => void;
};

export function SupplierOverview({
  supplier,
  categories,
  productCount,
  boundProductCount,
  loading,
  onEdit,
  onAdd,
}: SupplierOverviewProps) {
  const selectedPaymentMethod = supplier?.paymentMethod
    ? paymentMethodLabelMap[supplier.paymentMethod] || supplier.paymentMethod
    : "待设置";
  const selectedPaymentTerms = supplier?.paymentTerms
    ? `${supplier.paymentTerms} 天账期`
    : "即时结算";
  return (
    <div className="suppliers-panel suppliers-heroPanel">
      {supplier ? (
        <div className="suppliers-heroLayout">
          <div className="suppliers-heroMain">
            <div className="suppliers-heroTop">
              <div className="suppliers-heroIdentity">
                <div className="suppliers-heroAvatar">
                  {supplier.name?.trim().charAt(0) || "供"}
                </div>
                <div className="suppliers-heroHeadline">
                  <div className="suppliers-heroHeadlineRow">
                    <h2>{supplier.name}</h2>
                    <Tag
                      className={`suppliers-statusPill ${
                        supplier.status === 1 ? "is-enabled" : "is-disabled"
                      }`}
                    >
                      {supplier.status === 1 ? "启用" : "禁用"}
                    </Tag>
                  </div>
                  <div className="suppliers-heroMetaRow">
                    <span className="suppliers-heroMetaItem">
                      <span className="suppliers-heroMetaLabel">编码</span>
                      <span className="suppliers-heroMetaValue">
                        {supplier.code || "编码保存后生成"}
                      </span>
                    </span>
                    <span className="suppliers-heroMetaItem">
                      <span className="suppliers-heroMetaLabel">联系人</span>
                      <span className="suppliers-heroMetaValue">
                        {supplier.contact || "待补充"}
                      </span>
                    </span>
                    <span className="suppliers-heroMetaItem">
                      <span className="suppliers-heroMetaLabel">电话</span>
                      <span className="suppliers-heroMetaValue">
                        {supplier.phone || "待补充"}
                      </span>
                    </span>
                    <span className="suppliers-heroMetaItem">
                      <span className="suppliers-heroMetaLabel">结算方式</span>
                      <span className="suppliers-heroMetaValue">
                        {selectedPaymentMethod}
                      </span>
                    </span>
                    <span className="suppliers-heroMetaItem">
                      <span className="suppliers-heroMetaLabel">账期</span>
                      <span className="suppliers-heroMetaValue">
                        {selectedPaymentTerms}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="suppliers-heroActions">
                <Button
                  className="suppliers-secondaryButton"
                  icon={<EditOutlined />}
                  onClick={() => {
                    void onEdit(supplier);
                  }}
                >
                  资料
                </Button>
                <Button
                  className="suppliers-primaryButton"
                  icon={<FolderOutlined />}
                  onClick={() => {
                    void onEdit(supplier);
                  }}
                >
                  分类
                </Button>
              </div>
            </div>

            <div className="suppliers-metrics">
              <div className="suppliers-metricStrip refined-summary-stat" data-summary-tone="info">
                <div className="suppliers-metricStripTitle refined-summary-label">供应范围</div>
                <div className="suppliers-metricPairs">
                  <div className="suppliers-metricPair">
                    <span className="suppliers-metricTerm refined-summary-note">分类</span>
                    <span className="suppliers-metricNumber is-primary refined-summary-value">
                      {categories.length}
                    </span>
                  </div>
                  <div className="suppliers-metricPair">
                    <span className="suppliers-metricTerm refined-summary-note">分类商品</span>
                    <span className="suppliers-metricNumber refined-summary-value">
                      {productCount}
                    </span>
                  </div>
                </div>
              </div>
              <div className="suppliers-metricStrip refined-summary-stat" data-summary-tone="success">
                <div className="suppliers-metricStripTitle refined-summary-label">绑定结果</div>
                <div className="suppliers-metricPairs">
                  <div className="suppliers-metricPair">
                    <span className="suppliers-metricTerm refined-summary-note">已绑商品</span>
                    <span className="suppliers-metricNumber is-danger refined-summary-value">
                      {boundProductCount}
                    </span>
                  </div>
                  <div className="suppliers-metricPair">
                    <span className="suppliers-metricTerm refined-summary-note">结算</span>
                    <span className="suppliers-metricMetaValue refined-summary-note">
                      {selectedPaymentTerms}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="suppliers-heroSide">
            <div className="suppliers-sideHeader">
              <div className="suppliers-sideTitle">
                <div className="suppliers-iconBadge">
                  <FolderOutlined />
                </div>
                <div>
                  <h4>已绑分类</h4>
                  <p>仅在资料中维护</p>
                </div>
              </div>
              <span className="suppliers-countChip">
                {categories.length} 项
              </span>
            </div>

            <Spin spinning={loading}>
              {categories.length === 0 ? (
                <div className="suppliers-emptyBox">
                  <Empty
                    description="该供应商尚未预设分类"
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                  />
                </div>
              ) : (
                <div className="suppliers-boundTags">
                  {categories.map((category) => (
                    <Tag key={category.id} className="suppliers-boundTag">
                      {category.name}
                    </Tag>
                  ))}
                </div>
              )}
            </Spin>
          </div>
        </div>
      ) : (
        <div className="suppliers-emptyState">
          <div className="suppliers-emptyIcon">
            <ShopOutlined />
          </div>
          <h3>先选择一家供应商</h3>
          <p>左侧选中供应商后，可在这里查看概览并绑定商品。</p>
          <Button
            className="suppliers-primaryButton"
            icon={<PlusOutlined />}
            onClick={onAdd}
          >
            新增第一家供应商
          </Button>
        </div>
      )}
    </div>
  );
}
