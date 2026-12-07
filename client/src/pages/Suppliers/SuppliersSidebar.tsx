import React from "react";
import { Button, Empty, Input, Pagination, Spin, Tag, Tooltip } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  ReloadOutlined,
  SearchOutlined,
  ShopOutlined,
} from "@ant-design/icons";
import type { Supplier } from "../../services/suppliers";

const pageSize = 10;
const getInitial = (name?: string) => name?.trim().charAt(0) || "供";
const activateOnKeyboard = (
  callback: () => void,
  event: React.KeyboardEvent<HTMLDivElement>,
) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    callback();
  }
};

type SuppliersSidebarProps = {
  data: Supplier[];
  loading: boolean;
  selectedSupplier: Supplier | null;
  keyword: string;
  total: number;
  page: number;
  sidebarTotalText: string;
  onKeywordChange: (value: string) => void;
  onPageChange: (page: number) => void;
  handleSearch: () => void;
  handleReset: () => void;
  handleSelectSupplier: (supplier: Supplier) => Promise<void>;
  handleEdit: (record: Supplier, event?: React.MouseEvent) => Promise<void>;
  handleDelete: (id: number, event?: React.MouseEvent) => void;
};

export const SuppliersSidebar: React.FC<SuppliersSidebarProps> = ({
  data,
  loading,
  selectedSupplier,
  keyword,
  total,
  page,
  sidebarTotalText,
  onKeywordChange,
  onPageChange,
  handleSearch,
  handleReset,
  handleSelectSupplier,
  handleEdit,
  handleDelete,
}) => (
  <aside className="suppliers-panel suppliers-sidebarPanel">
    <div className="suppliers-sidebarHeader">
      <div className="suppliers-titleRow">
        <div className="suppliers-iconBadge">
          <ShopOutlined />
        </div>
        <div className="suppliers-titleBlock">
          <h2>供应商列表</h2>
          <p>选择供应商后维护分类与商品绑定</p>
        </div>
      </div>
    </div>

    <div className="suppliers-searchWrap">
      <div className="suppliers-searchBar">
        <SearchOutlined className="suppliers-searchLeading" />
        <Input
          className="suppliers-searchInput"
          bordered={false}
          aria-label="搜索供应商"
          placeholder="搜索供应商名称、编码或联系人"
          value={keyword}
          onChange={(event) => onKeywordChange(event.target.value)}
          onPressEnter={handleSearch}
          allowClear
        />
        <div className="suppliers-searchActions">
          <Tooltip title="搜索">
            <Button
              className="suppliers-iconButton"
              icon={<SearchOutlined />}
              aria-label="搜索供应商"
              onClick={handleSearch}
            />
          </Tooltip>
          <Tooltip title="重置并刷新">
            <Button
              className="suppliers-iconButton"
              icon={<ReloadOutlined />}
              aria-label="重置供应商筛选"
              onClick={handleReset}
            />
          </Tooltip>
        </div>
      </div>
    </div>

    <div className="suppliers-list">
      {loading && data.length === 0 ? (
        <div className="suppliers-emptyBox">
          <Spin />
        </div>
      ) : data.length === 0 ? (
        <div className="suppliers-emptyBox">
          <Empty
            description="暂无供应商数据"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        </div>
      ) : (
        data.map((supplier) => {
          const isSelected = supplier.id === selectedSupplier?.id;
          const isEnabled = supplier.status === 1;
          const supplierMetaText = supplier.contact
            ? `联系人：${supplier.contact}`
            : "待补充联系人";
          const supplierTermText = supplier.paymentTerms
            ? `账期 ${supplier.paymentTerms} 天`
            : "即时结算";

          return (
            <div
              key={supplier.id}
              className={`suppliers-supplierCard${isSelected ? " is-active" : ""}`}
              role="button"
              aria-label={`选择供应商 ${supplier.name}`}
              aria-pressed={isSelected}
              tabIndex={0}
              onClick={() => {
                void handleSelectSupplier(supplier);
              }}
              onKeyDown={(event) => {
                activateOnKeyboard(() => {
                  void handleSelectSupplier(supplier);
                }, event);
              }}
            >
              <div className="suppliers-supplierAvatar">
                {getInitial(supplier.name)}
              </div>
              <div className="suppliers-supplierMain">
                <div className="suppliers-supplierName">{supplier.name}</div>
                <div className="suppliers-supplierCode">
                  {supplier.code || "编码保存后生成"}
                </div>
                <div className="suppliers-supplierMeta">
                  <span>{supplierMetaText}</span>
                  <span>·</span>
                  <span>{supplierTermText}</span>
                </div>
              </div>
              <div className="suppliers-supplierSide">
                <Tag
                  className={`suppliers-statusPill ${
                    isEnabled ? "is-enabled" : "is-disabled"
                  }`}
                >
                  {isEnabled ? "启用" : "禁用"}
                </Tag>
                <div className="suppliers-supplierActions">
                  <Tooltip title="编辑供应商">
                    <Button
                      type="text"
                      icon={<EditOutlined />}
                      aria-label={`编辑供应商 ${supplier.name}`}
                      onClick={(event) => {
                        void handleEdit(supplier, event);
                      }}
                    />
                  </Tooltip>
                  <Tooltip title="删除供应商">
                    <Button
                      type="text"
                      danger={!isSelected}
                      icon={<DeleteOutlined />}
                      aria-label={`删除供应商 ${supplier.name}`}
                      onClick={(event) => handleDelete(supplier.id, event)}
                    />
                  </Tooltip>
                </div>
              </div>
            </div>
          );
        })
      )}
    </div>

    <div className="suppliers-sidebarFooter">
      <div className="suppliers-footerText">{sidebarTotalText}</div>
      <Pagination
        className="suppliers-pagination"
        current={page}
        pageSize={pageSize}
        total={total}
        showSizeChanger={false}
        onChange={(nextPage) => onPageChange(nextPage)}
        size="small"
      />
    </div>
  </aside>
);
