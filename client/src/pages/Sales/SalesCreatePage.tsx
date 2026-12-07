import { useFinishWorkspacePage, useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import React, { useState, useEffect, useMemo } from "react";
import { isAxiosError } from "axios";
import { Card, Table, Button, Space, Modal, Alert, App, ConfigProvider, message as globalMessage } from "antd";
import {
  SaveOutlined,
  CarOutlined,
} from "@ant-design/icons";
import {
  salesService,
  type CreateSalesOrderPayload,
  type SalesOrder,
} from "../../services/sales";
import {
  ordinarySalesRecovery,
  type OrdinarySalesRecoveryLease,
} from "../../services/ordinarySalesRecovery";
import { getSessionScope, isSessionCurrent, type SessionScope } from "../../lib/sessionBoundary";
import { customerService } from "../../services/customers";
import { triggerTodoRefresh } from "../../utils/todoEvents";
import { useSalesCreateItems } from "./useSalesCreateItems";
import { clientLogger } from "../../utils/logger";
import { buildSalesCreateColumns, isInvalidSalesCreatePrice } from "./salesCreateColumns";
import { useUserStore } from "../../stores/userStore";
import { SalesCreateSummary } from "./components/SalesCreateSummary";
import { SalesCreateBasicInfo } from "./components/SalesCreateBasicInfo";
import { SalesStockShortageAlert } from "./components/SalesStockShortageAlert";
import { buildSnapshotData } from "./salesCreateSnapshot";
import "./SalesCreatePage.css";
import "./SalesWorkspace.css";

import type {
  CustomerOption,
  DeliveryAddressId,
  SnapshotData,
} from "./salesCreateTypes";

const getErrorMessage = (error: unknown, fallbackMessage: string) =>
  error instanceof Error && error.message ? error.message : fallbackMessage;

type OrdinarySalesResult = {
  order: SalesOrder;
  lease: OrdinarySalesRecoveryLease;
  fresh: boolean;
};

const SalesCreate: React.FC = () => {
  const finishPage = useFinishWorkspacePage();
  const { message } = App.useApp();
  const { hasPermission, user, token, aiSessionRevision } = useUserStore();
  const accountId = user?.id;
  const sessionScope = getSessionScope();
  const sessionReady = Boolean(token && sessionScope && sessionScope.userId === accountId &&
    sessionScope.revision === aiSessionRevision);

  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [defaultCustomerId, setDefaultCustomerId] = useState<number>();
  const {
    items, priceRefresh, pricesBlocked, fetchProductOptions,
    handleProductSelect, updateItem, updatePrice, removeItem, clearItems, invalidateItemRemoval,
    applyDefaultCustomer, refreshCustomerPrices, summary,
    insufficientStockItems, hasInsufficientStock,
  } = useSalesCreateItems(defaultCustomerId);
  const [deliveryAddressId, setDeliveryAddressId] =
    useState<DeliveryAddressId>("primary");
  const [remark, setRemark] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittingForApproval, setSubmittingForApproval] = useState(false);
  const requestInFlightRef = React.useRef(false);
  const mountedRef = React.useRef(false);
  const completedOrdinaryRef = React.useRef<{
    lease: OrdinarySalesRecoveryLease;
    scope: SessionScope;
  }>();
  React.useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const canAct = (scope: SessionScope | null): scope is SessionScope => {
    if (!mountedRef.current || !isSessionCurrent(scope)) return false;
    const { token, user, aiSessionRevision, hasPermission: checkPermission } = useUserStore.getState();
    return Boolean(token && user?.id === scope.userId && aiSessionRevision === scope.revision &&
      checkPermission("sales:create"));
  };
  const canConfirm = (scope: SessionScope | null): scope is SessionScope =>
    canAct(scope) && useUserStore.getState().hasPermission("sales:approve");
  const [priceErrorMode, setPriceErrorMode] = useState<"ordinary" | null>(null);
  const itemsContainerRef = React.useRef<HTMLElement>(null);
  const priceErrorIdPrefix = React.useId();
  const [priceFocusRequest, setPriceFocusRequest] = useState<{ productId: number } | null>(null);
  const invalidPriceItems = priceErrorMode === null ? [] : items.filter((item) =>
    isInvalidSalesCreatePrice(item, true),
  );
  const focusPriceItem = React.useCallback((productId: number) => {
    const input = itemsContainerRef.current?.querySelector<HTMLInputElement>(`[data-product-price-id="${productId}"] input`);
    input?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    input?.focus({ preventScroll: true });
  }, []);
  React.useLayoutEffect(() => {
    if (priceFocusRequest) focusPriceItem(priceFocusRequest.productId);
  }, [priceFocusRequest, focusPriceItem]);
  const validateItemPrices = () => {
    const firstInvalid = items.find((item) => isInvalidSalesCreatePrice(item, true));
    if (!firstInvalid) return true;
    setPriceErrorMode("ordinary");
    message.error(firstInvalid.priceEntry === "empty"
      ? `请填写商品 "${firstInvalid.name}" 的销售单价`
      : `商品 "${firstInvalid.name}" 的销售单价不能为 0`);
    setPriceFocusRequest({ productId: firstInvalid.productId });
    return false;
  };
  const [needSplitDelivery, setNeedSplitDelivery] = useState(false); // 是否需要分批送货
  const [splitDeliveryConfirmVisible, setSplitDeliveryConfirmVisible] =
    useState(false); // 分批送货确认弹窗
  const [pendingAction, setPendingAction] = useState<"draft" | "confirm" | null>(
    null,
  ); // 待执行的操作
  const pendingDraftScopeRef = React.useRef<SessionScope | null>(null);
  const pendingConfirmScopeRef = React.useRef<SessionScope | null>(null);
  const { cancelPage } = useWorkspaceUnsavedChanges(
    defaultCustomerId !== undefined || items.length > 0 || remark !== "" ||
    needSplitDelivery || deliveryAddressId !== "primary",
  );

  const ensurePricesReady = () => {
    if (!pricesBlocked) return true;
    message.error(priceRefresh.error
      ? "客户价格尚未确认，请重试取价后保存"
      : "正在刷新客户价格，请稍后保存");
    return false;
  };

  const isSaving = submitting || submittingForApproval;
  const hasKnownOrdinaryOrder = useMemo(() => {
    if (accountId === undefined || isSaving) return false;
    const completed = completedOrdinaryRef.current;
    if (completed?.scope.userId === accountId && completed.scope.revision === aiSessionRevision) {
      return true;
    }
    try {
      return Boolean(ordinarySalesRecovery.read(accountId)?.order);
    } catch {
      // 实际点击后重新读取并显示错误。
      return false;
    }
  }, [accountId, aiSessionRevision, isSaving]);
  // 加载客户列表
  useEffect(() => {
    let active = true;
    const loadCustomers = async () => {
      const res = await customerService.getAllCustomers();
      if (active && res.success && res.data) {
        setCustomers(res.data);
      }
    };

    void loadCustomers();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setDeliveryAddressId("primary");
  }, [defaultCustomerId]);

  const buildSalesOrderPayload = (snapshotData: SnapshotData): CreateSalesOrderPayload => ({
    customerId: defaultCustomerId!,
    items: items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      price: item.price,
      itemRemark: item.itemRemark || undefined,
    })),
    remark,
    needSplitDelivery,
    ...snapshotData,
  });

  const clearRecovery = (lease: OrdinarySalesRecoveryLease) => {
    try {
      ordinarySalesRecovery.clear(lease);
    } catch (error) {
      clientLogger.error("清理销售创建恢复记录失败:", error);
    }
  };

  const readOriginalOrder = async (lease: OrdinarySalesRecoveryLease, scope: SessionScope) => {
    if (!lease.order || !canAct(scope)) return null;
    const { id, orderNo } = lease.order;
    const response = await salesService.getSalesOrderById(id);
    if (!canAct(scope)) return null;
    const order = response.data;
    if (!response.success || !order) {
      throw new Error(response.message || "读取原销售单失败，请重试");
    }
    // 恢复按实际响应核对身份，不把退役字段重新加入普通 DTO。
    const orderType = Reflect.get(order, "orderType");
    if (
      order.id !== id ||
      order.orderNo !== orderNo ||
      (orderType !== undefined && orderType !== "standard") ||
      Reflect.get(order, "comprehensiveOrderId") != null
    ) {
      throw new Error("销售单身份已变化，请核对原单");
    }
    return order;
  };

  const getOrdinaryOrder = async (
    scope: SessionScope,
    onlyRecover: boolean,
    canContinue = canAct,
  ): Promise<OrdinarySalesResult | null> => {
    const readKnown = async (lease: OrdinarySalesRecoveryLease) => {
      const order = await readOriginalOrder(lease, scope);
      return order ? { order, lease, fresh: false } : null;
    };

    const saved = ordinarySalesRecovery.read(scope.userId);
    if (saved?.order) return readKnown(saved);
    const completed = completedOrdinaryRef.current;
    if (!saved && completed?.scope === scope) return readKnown(completed.lease);
    if (onlyRecover) throw new Error("销售创建恢复记录已变化，请核对原单");

    const customer = customers.find((entry) => entry.id === defaultCustomerId);
    const payload = buildSalesOrderPayload(buildSnapshotData(customer, deliveryAddressId));
    const { lease, fresh } = await ordinarySalesRecovery.acquire(scope.userId, payload);
    if (!canContinue(scope)) return null;
    if (lease.order) return readKnown(lease);

    let response: Awaited<ReturnType<typeof salesService.createSalesOrder>>;
    try {
      response = await salesService.createSalesOrder(payload, {
        idempotencyKey: lease.key,
        sessionRevision: scope.revision,
      });
    } catch (error) {
      if (
        isAxiosError<{ success?: boolean; message?: string }>(error) &&
        error.response?.data?.success === false &&
        ((fresh && error.response.status === 400) ||
          (error.response.status === 410 &&
            error.response.data.message === "该请求对应的销售单已删除"))
      ) {
        clearRecovery(lease);
      }
      throw error;
    }
    if (!response.success || !response.data) {
      throw new Error(response.message || "销售单创建结果未确认，请按原输入重试");
    }
    // 即使创建响应晚于页面离开，也只向原账号的原租约交接身份。
    const known = ordinarySalesRecovery.rememberOrder(lease, response.data);
    if (!canAct(scope)) return null;
    return fresh ? { order: response.data, lease: known, fresh } : readKnown(known);
  };

  const finishOrdinaryOrder = (
    result: OrdinarySalesResult,
    scope: SessionScope,
    destination: string,
  ) => {
    completedOrdinaryRef.current = { lease: result.lease, scope };
    clearRecovery(result.lease);
    finishPage(destination);
  };

  // 保存草稿
  const handleSaveDraft = async () => {
    if (requestInFlightRef.current) return;
    const scope = getSessionScope();
    if (!canAct(scope)) {
      message.error("销售创建恢复需要当前账号");
      return;
    }
    if (hasKnownOrdinaryOrder) {
      pendingDraftScopeRef.current = scope;
      await doSaveDraft(true);
      return;
    }
    if (!ensurePricesReady()) return;
    if (!defaultCustomerId) {
      message.error("请选择客户");
      return;
    }
    if (items.length === 0) {
      message.error("请添加商品");
      return;
    }

    // 校验数量和单价
    const invalidQuantityItem = items.find((item) => item.quantity <= 0);
    if (invalidQuantityItem) {
      message.error(`商品 "${invalidQuantityItem.name}" 的数量不能为 0`);
      return;
    }

    if (!validateItemPrices()) return;

    pendingDraftScopeRef.current = scope;

    if (needSplitDelivery) {
      // 分批送货模式下弹出确认弹窗
      setPendingAction("draft");
      setSplitDeliveryConfirmVisible(true);
      return;
    }

    await doSaveDraft();
  };

  // 实际执行保存草稿
  const doSaveDraft = async (onlyRecover = false) => {
    if (requestInFlightRef.current) return;
    const scope = pendingDraftScopeRef.current;
    if (!canAct(scope) || (!onlyRecover && !ensurePricesReady())) return;

    invalidateItemRemoval();
    requestInFlightRef.current = true;
    setSubmitting(true);
    try {
      const result = await getOrdinaryOrder(scope, onlyRecover);
      if (!result || !canAct(scope)) return;
      if (result.fresh && result.order.status === "draft") {
        message.success("销售单已保存为草稿");
        finishOrdinaryOrder(result, scope, "/sales");
      } else {
        finishOrdinaryOrder(result, scope, `/sales/${result.order.id}`);
      }
    } catch (error) {
      clientLogger.error("保存草稿失败:", error);
      if (canAct(scope)) {
        message.error(getErrorMessage(error, "保存草稿失败，请重试"));
      }
    } finally {
      requestInFlightRef.current = false;
      if (mountedRef.current) setSubmitting(false);
      pendingDraftScopeRef.current = null;
    }
  };

  const validatePrimaryOrder = () => {
    if (!ensurePricesReady()) return false;
    if (!defaultCustomerId) {
      message.error("请选择客户");
      return false;
    }
    if (items.length === 0) {
      message.error("请添加商品");
      return false;
    }

    // 校验数量和单价
    const invalidQuantityItem = items.find((item) => item.quantity <= 0);
    if (invalidQuantityItem) {
      message.error(`商品 "${invalidQuantityItem.name}" 的数量不能为 0`);
      return false;
    }

    if (!validateItemPrices()) return false;

    // 直接出库前保留库存提示，分批仍在实际送达时核库存。
    if (hasInsufficientStock && !needSplitDelivery) {
      message.error("库存不足，请采购相关商品");
      return false;
    }

    return true;
  };

  const handleSaveAndConfirm = async () => {
    if (!sessionReady || requestInFlightRef.current) return;
    const scope = getSessionScope();
    if (!canConfirm(scope)) return;
    if (hasKnownOrdinaryOrder) {
      pendingConfirmScopeRef.current = scope;
      await doSaveAndConfirm(true);
      return;
    }
    if (!validatePrimaryOrder()) return;

    pendingConfirmScopeRef.current = scope;
    if (needSplitDelivery) {
      setPendingAction("confirm");
      setSplitDeliveryConfirmVisible(true);
      return;
    }
    await doSaveAndConfirm();
  };

  const doSaveAndConfirm = async (onlyRecover = false) => {
    if (requestInFlightRef.current) return;
    const scope = pendingConfirmScopeRef.current;
    if (!canConfirm(scope) || (!onlyRecover && !ensurePricesReady())) return;

    invalidateItemRemoval();
    requestInFlightRef.current = true;
    setSubmittingForApproval(true);
    try {
      const saved = await getOrdinaryOrder(scope, onlyRecover, canConfirm);
      if (!saved || !canConfirm(scope)) return;
      const { order, lease } = saved;
      const identity = lease.order;
      if (!identity) throw new Error("销售创建恢复记录缺少原单身份");

      const handoff = (current: SalesOrder, reason?: string) => {
        const destination = `/sales/${current.id}`;
        // 完成交接会关闭创建标签，恢复结果应继续显示在原单详情。
        if (current.status === "completed") {
          globalMessage.success("已核实原销售单已确认");
        } else if (current.status === "in_progress" && current.needSplitDelivery === true) {
          globalMessage.success("已核实原销售单已确认，请在详情查看分批送货进度");
        } else {
          const statusMessage = current.status === "draft"
            ? "原销售单仍为草稿，请在详情核对后手动确认"
            : "原销售单状态已有变化，请在详情核对";
          globalMessage.warning(reason ? `${reason}。${statusMessage}` : statusMessage);
          finishPage(destination);
          return;
        }
        triggerTodoRefresh();
        finishOrdinaryOrder(saved, scope, destination);
      };

      // 已持久交接或使用原键找回的单据只回查，从详情再由用户明确操作。
      if (!saved.fresh || order.status !== "draft") {
        handoff(order);
        return;
      }

      try {
        const response = await salesService.confirmSalesOrder(
          identity.id,
          { silentError: true, _sessionRevision: scope.revision },
          identity.orderNo,
        );
        if (!canConfirm(scope)) return;
        if (response.success !== true) throw new Error(response.message || "确认销售单失败");
      } catch (error) {
        if (!canConfirm(scope)) return;
        clientLogger.error("销售单已保存，确认未获成功回执:", error);
        // 确认已发送，只读取同一单据，不在创建页再次提交确认。
        const current = await readOriginalOrder(lease, scope);
        if (current && canConfirm(scope)) {
          handoff(current, getErrorMessage(error, "确认结果未获回执"));
        }
        return;
      }

      message.success(order.needSplitDelivery
        ? "销售单已保存并确认，请按批创建送货单"
        : "销售单已保存并确认");
      triggerTodoRefresh();
      finishOrdinaryOrder(saved, scope, "/sales");
    } catch (error) {
      clientLogger.error("保存并确认销售单失败:", error);
      if (canConfirm(scope)) {
        message.error(getErrorMessage(error, "销售单确认结果未核实，请稍后回查原单"));
      }
    } finally {
      requestInFlightRef.current = false;
      if (mountedRef.current) setSubmittingForApproval(false);
      pendingConfirmScopeRef.current = null;
    }
  };

  // 判断当前客户是否有额外的收货地址
  const hasAdditionalAddresses = useMemo(() => {
    if (!defaultCustomerId) return false;
    const customer = customers.find((c) => c.id === defaultCustomerId);
    return customer?.addresses && customer.addresses.length > 0;
  }, [defaultCustomerId, customers]);

  // 表格列定义（根据客户是否有额外收货地址动态生成）
  const columns = useMemo(
    () => buildSalesCreateColumns({ updateItem, updatePrice, removeItem, disabled: isSaving, priceErrorMode, priceErrorIdPrefix }),
    [updateItem, updatePrice, removeItem, isSaving, priceErrorMode, priceErrorIdPrefix],
  );

  return (
    <ConfigProvider componentDisabled={isSaving}>
    <Card className="order-create-page sales-create-page"
      title={
        <header className="management-page-heading"><h1>新增销售单</h1><p>选择客户与商品，确认价格、数量和配送方式。</p></header>
      }
      bordered={false}
    >
      {/* 基本信息 */}
      <section className="sales-create-basics" aria-label="客户与配送">
      <h2>客户与配送</h2>
      <SalesCreateBasicInfo
        disabled={isSaving}
        key={defaultCustomerId === undefined ? "no-customer" : defaultCustomerId}
        customers={customers}
        defaultCustomerId={defaultCustomerId}
        setDefaultCustomerId={setDefaultCustomerId}
        deliveryAddressId={deliveryAddressId}
        setDeliveryAddressId={setDeliveryAddressId}
        hasAdditionalAddresses={hasAdditionalAddresses}
        itemCount={items.length}
        applyDefaultCustomer={applyDefaultCustomer}
        fetchProductOptions={fetchProductOptions}
        handleProductSelect={handleProductSelect}
        remark={remark}
        setRemark={setRemark}
        needSplitDelivery={needSplitDelivery}
        setNeedSplitDelivery={setNeedSplitDelivery}
      />
      </section>
      <section className="sales-create-items" aria-label="商品明细" ref={itemsContainerRef}>
      <h2>商品明细</h2>
      <SalesCreateSummary
        disabled={isSaving}
        summary={summary}
        itemCount={items.length}
        clearItems={clearItems}
      />

      {/* 库存不足提示 - 分批送货模式下不显示 */}
      {hasInsufficientStock && !needSplitDelivery && (
        <SalesStockShortageAlert insufficientStockItems={insufficientStockItems} />
      )}

      {items.length > 0 && (priceRefresh.loading || priceRefresh.error) && (
        <Alert
          type={priceRefresh.error ? "error" : "info"}
          showIcon
          message={priceRefresh.error ? "客户价格刷新失败，暂不能保存" : "正在刷新客户价格，请稍后保存"}
          description={priceRefresh.error}
          action={priceRefresh.error ? <Button onClick={() => { void refreshCustomerPrices(); }}>重试取价</Button> : undefined}
          style={{ marginBottom: 16 }}
        />
      )}

      {/* 商品列表 */}
      {invalidPriceItems.length > 0 && (
        <Alert
          type="error"
          showIcon
          message={`有 ${invalidPriceItems.length} 项商品价格待修正`}
          description={<Space wrap style={{ maxHeight: 120, overflowY: "auto", width: "100%" }}>{invalidPriceItems.map((item) => (
            <Button key={item.productId} type="link" size="small" onClick={() => focusPriceItem(item.productId)}>
              第 {items.indexOf(item) + 1} 行 {item.name}：{item.priceEntry === "empty" ? "请输入销售单价" : "销售单价须大于 0"}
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
        bordered
        locale={{ emptyText: "请添加商品" }}
        scroll={{ x: "max-content", y: 400 }}
      />
      </section>

      {/* 操作按钮 */}
      <div className="sales-create-footer">
        <Space className="order-create-actions" size="large" wrap>
          <Button size="large" onClick={() => cancelPage("/sales")}>
            取消
          </Button>
          <Button
            size="large"
            icon={<SaveOutlined />}
            onClick={() => {
              void handleSaveDraft();
            }}
            loading={submitting}
            disabled={
              isSaving || !sessionReady || !hasPermission("sales:create") ||
              (!hasKnownOrdinaryOrder && (!defaultCustomerId || items.length === 0 || pricesBlocked))
            }
          >
            保存草稿
          </Button>
          <Button
            type="primary"
            size="large"
            icon={<SaveOutlined />}
            onClick={handleSaveAndConfirm}
            loading={submittingForApproval}
            disabled={
              isSaving || !sessionReady || !hasPermission("sales:create") || !hasPermission("sales:approve") ||
              (!hasKnownOrdinaryOrder && (!defaultCustomerId || items.length === 0 || pricesBlocked))
            }
          >
            保存并确认 (¥{summary.totalAmount.toFixed(2)})
          </Button>
        </Space>
      </div>

      {/* 分批送货确认弹窗 */}
      <Modal
        rootClassName="sales-secondary-dialog"
        title={
          <Space>
            <CarOutlined />
            <span>分批送货提醒</span>
          </Space>
        }
        open={splitDeliveryConfirmVisible}
        onCancel={() => {
          setSplitDeliveryConfirmVisible(false);
          setPendingAction(null);
          pendingDraftScopeRef.current = null;
          pendingConfirmScopeRef.current = null;
        }}
        footer={[
          <Button
            key="cancel"
            onClick={() => {
              setSplitDeliveryConfirmVisible(false);
              setPendingAction(null);
              pendingDraftScopeRef.current = null;
              pendingConfirmScopeRef.current = null;
            }}
          >
            返回修改
          </Button>,
          <Button
            key="confirm"
            type="primary"
            loading={submitting || submittingForApproval}
            onClick={() => {
              setSplitDeliveryConfirmVisible(false);
              if (pendingAction === "draft") {
                doSaveDraft();
              } else if (pendingAction === "confirm") {
                void doSaveAndConfirm();
              }
              setPendingAction(null);
              pendingDraftScopeRef.current = null;
              pendingConfirmScopeRef.current = null;
            }}
          >
            {pendingAction === "confirm" ? "确认并保存" : "确认提交"}
          </Button>,
        ]}
        width={500}
      >
        <Alert
          message="已启用分批送货"
          description={
            <div>
              <p>该订单将启用分批送货模式：</p>
              <ul style={{ margin: "8px 0", paddingLeft: 20 }}>
                <li>销售确认时不会自动出库</li>
                <li>需要手动创建送货单进行分批发货</li>
                <li>适用于大批量订单或需要多次送货的情况</li>
              </ul>
            </div>
          }
          type="info"
          showIcon
        />
      </Modal>
    </Card>
    </ConfigProvider>
  );
};

export default SalesCreate;
