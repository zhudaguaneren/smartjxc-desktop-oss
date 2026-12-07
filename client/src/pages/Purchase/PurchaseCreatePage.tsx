import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./PurchaseWorkspace.css";
import {
  Card,
  Form,
  Select,
  Table,
  Button,
  Space,
  Row,
  Col,
  Input,
  Divider,
  Statistic,
  Alert,
  ConfigProvider,
  message,
} from "antd";
import {
  ShoppingCartOutlined,
  ShopOutlined,
  PlusOutlined,
  ClearOutlined,
} from "@ant-design/icons";
import type { SupplierBoundProduct } from "../../services/suppliers";
import SearchSelect from "../../components/SearchSelect/index";
import { useUserStore } from "../../stores/userStore";
import { PurchaseCreateActions } from "./PurchaseCreateActions";
import { usePurchaseCreateSession } from "./usePurchaseCreateSession";

const PurchaseCreateContent: React.FC<{ draftOwner: string }> = ({
  draftOwner,
}) => {
  const {
    cancelPage,
    suppliers,
    supplierLoadStatus,
    retrySuppliers,
    items,
    selectedSupplierId,
    remark,
    setRemark,
    submitting,
    submittingForApproval,
    hasLocalPriceDraft,
    handleSupplierChange,
    selectedSupplierName,
    fetchProductOptions,
    handleProductSelect,
    clearItems,
    canSaveDraft,
    canSubmitPurchase,
    handleSavePriceDraft,
    handleClearPriceDraft,
    handleSaveDraft,
    handleSaveAndConfirm,
    handleCreateFormKeyDown,
    columns,
    summary,
    itemsContainerRef,
    focusPriceItem,
    showPriceErrors,
    invalidPriceItems,
  } = usePurchaseCreateSession(draftOwner);
  const isSaving = submitting || submittingForApproval;
  const canApprovePurchase = useUserStore((state) => state.hasPermission("purchases:approve"));

  const handleOrdinaryConfirm = () => {
    if (!useUserStore.getState().hasPermission("purchases:approve")) {
      message.warning("当前账号无权执行此操作");
      return;
    }
    void handleSaveAndConfirm();
  };

  return (
    <ConfigProvider componentDisabled={isSaving}>
    <Card
      className="order-create-page purchase-create-page"
      title={
        <Space>
          <ShoppingCartOutlined />
          <h1>新增采购单</h1>
        </Space>
      }
      bordered={false}
    >
      <div data-form-behavior-scope="true" onKeyDown={handleCreateFormKeyDown} ref={itemsContainerRef}>
        <Form layout="vertical" style={{ marginBottom: 24 }}>
          <Row gutter={24}>
            <Col xs={24} md={12} xl={8}>
              <Form.Item
                label={
                  <>
                    <ShopOutlined /> 采购供应商
                  </>
                }
                tooltip="一张采购单只允许对应一家供应商"
              >
                <Select
                  placeholder="请选择采购供应商"
                  value={selectedSupplierId}
                  onChange={handleSupplierChange}
                  options={suppliers.map((supplier) => ({
                    label: supplier.name,
                    value: supplier.id,
                  }))}
                  showSearch
                  optionFilterProp="label"
                  filterOption={(input, option) => {
                    const label = String(option?.label || "").toLowerCase();
                    return label.includes(input.toLowerCase());
                  }}
                  style={{ width: "100%" }}
                  loading={supplierLoadStatus === "loading"}
                  allowClear
                  disabled={isSaving || supplierLoadStatus !== "success"}
                />
                {supplierLoadStatus === "error" && (
                  <Alert
                    type="error"
                    showIcon
                    message="供应商加载失败，请重试"
                    style={{ marginTop: 8 }}
                    action={<Button size="small" onClick={retrySuppliers}>重试供应商</Button>}
                  />
                )}
              </Form.Item>
            </Col>
            <Col xs={24} md={12} xl={8}>
              <Form.Item
                label={
                  <>
                    <PlusOutlined /> 添加商品
                  </>
                }
                tooltip="仅显示当前供应商已绑定商品"
              >
                <SearchSelect<SupplierBoundProduct>
                  key={selectedSupplierId || "empty"}
                  placeholder={selectedSupplierId ? "输入商品名称/编码搜索绑定商品" : "请先选择采购供应商"}
                  fetchOptions={fetchProductOptions}
                  fetchOnEmptySearch
                  onChange={handleProductSelect}
                  value={null}
                  size="middle"
                  disabled={isSaving || !selectedSupplierId}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12} xl={8}>
              <Form.Item label="备注">
                <Input.TextArea
                  value={remark}
                  onChange={(event) => setRemark(event.target.value)}
                  placeholder="采购备注（选填）"
                  rows={1}
                />
              </Form.Item>
            </Col>
          </Row>
        </Form>

        <Divider />

        <Row
          className="order-create-summary purchase-create-summary"
          gutter={[20, 16]}
          style={{ marginBottom: 16 }}
        >
          <Col xs={12} md={6} xl={4}>
            <Statistic
              title="商品种类"
              value={summary.totalItems}
              suffix="种"
            />
          </Col>
          <Col xs={12} md={6} xl={4}>
            <Statistic title="商品数量" value={summary.totalQty} suffix="件" />
          </Col>
          <Col xs={24} md={12} xl={6}>
            <Statistic title="采购供应商" value={selectedSupplierName} />
          </Col>
          <Col xs={12} md={6} xl={4}>
            <Statistic
              title="供应商数"
              value={summary.supplierCount}
              suffix="家"
            />
          </Col>
          <Col xs={24} md={12} xl={6}>
            <Statistic
              title="合计金额 (含税+运费)"
              value={summary.totalAmount}
              prefix="¥"
              precision={2}
              valueStyle={{ color: "var(--refined-text)" }}
            />
          </Col>
        </Row>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            marginBottom: 16,
          }}
        >
          <Button
            icon={<ClearOutlined />}
            onClick={clearItems}
            disabled={isSaving || items.length === 0}
          >
            清空列表
          </Button>
        </div>

        {items.length > 0 && !selectedSupplierId && (
          <Alert
            message="当前未选择采购供应商"
            description="请先选择采购供应商，再继续维护采购商品。"
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
          />
        )}

        {showPriceErrors && invalidPriceItems.length > 0 && (
          <Alert
            type="error"
            showIcon
            message={`有 ${invalidPriceItems.length} 项商品价格待修正`}
            description={<Space wrap style={{ maxHeight: 120, overflowY: "auto", width: "100%" }}>{invalidPriceItems.map((item) => (
              <Button key={item.productId} type="link" size="small" onClick={() => focusPriceItem(item.productId)}>
                第 {items.indexOf(item) + 1} 行 {item.name}：采购单价须大于 0
              </Button>
            ))}</Space>}
            style={{ marginBottom: 16 }}
          />
        )}
        <Table
          columns={columns}
          dataSource={items}
          rowKey="productId"
          pagination={false}
          size="middle"
          locale={{
            emptyText: selectedSupplierId ? "请添加商品" : "请先选择采购供应商",
          }}
          scroll={{ x: "max-content", y: 400 }}
        />

        <PurchaseCreateActions
          itemsCount={items.length}
          submitting={submitting}
          submittingForApproval={submittingForApproval}
          hasLocalPriceDraft={hasLocalPriceDraft}
          canSaveDraft={canSaveDraft}
          canSubmitPurchase={canSubmitPurchase && canApprovePurchase}
          usesApprovalAction={false}
          totalAmount={summary.totalAmount}
          onCancel={() => cancelPage("/purchase")}
          onSavePriceDraft={handleSavePriceDraft}
          onClearPriceDraft={handleClearPriceDraft}
          onSaveDraft={handleSaveDraft}
          onPrimarySave={handleOrdinaryConfirm}
        />
      </div>
    </Card>
    </ConfigProvider>
  );
};

const PurchaseCreate: React.FC = () => {
  const userId = useUserStore((state) => state.user?.id);
  const canViewSales = useUserStore((state) => state.hasPermission("sales:view"));
  const [searchParams] = useSearchParams();
  const oldSalesOrderIds = searchParams.getAll("salesOrderId");
  if (oldSalesOrderIds.length > 0) {
    const [id] = oldSalesOrderIds;
    const canOpenOriginal = canViewSales && oldSalesOrderIds.length === 1 &&
      /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
    return (
      <Card className="order-create-page purchase-create-page" title={<h1>新增采购单</h1>} bordered={false}>
        <Alert
          type="info"
          showIcon
          message="关联销售采购入口已停用"
          description="请在原销售单或采购单详情核对历史记录。"
          action={canOpenOriginal ? <Link to={`/sales/${id}`}>查看原销售单</Link> : undefined}
        />
      </Card>
    );
  }
  const owner = userId ? `${window.location.origin}:user:${userId}` : "";
  return <PurchaseCreateContent key={owner} draftOwner={owner} />;
};

export default PurchaseCreate;
