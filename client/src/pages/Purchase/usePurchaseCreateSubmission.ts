import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { isAxiosError } from "axios";
import type { Dayjs } from "dayjs";
import { message } from "antd";
import {
  purchaseService,
  type CreatePurchasePayload,
  type PurchaseOrder,
} from "../../services/purchases";
import {
  ordinaryPurchaseRecovery,
  type OrdinaryPurchaseRecoveryLease,
} from "../../services/ordinaryPurchaseRecovery";
import { getSessionScope, isSessionCurrent, type SessionScope } from "../../lib/sessionBoundary";
import { useUserStore } from "../../stores/userStore";
import { triggerTodoRefresh } from "../../utils/todoEvents";
import { clientLogger } from "../../utils/logger";
import type { ProductItem } from "./purchaseCreateTypes";

interface PurchaseCreateSubmissionOptions {
  items: ProductItem[];
  selectedSupplierId: number | undefined;
  remark: string;
  paymentTerms: string;
  dueDate: Dayjs | null;
  clearLocalPriceDraft: () => void;
  finishPage: (destination: string) => void;
  onInvalidPrice?: (productId: number) => void;
}

export function usePurchaseCreateSubmission({
  items,
  selectedSupplierId,
  remark,
  paymentTerms,
  dueDate,
  clearLocalPriceDraft,
  finishPage,
  onInvalidPrice,
}: PurchaseCreateSubmissionOptions) {
  const [submitting, setSubmitting] = useState(false);
  const [submittingForApproval, setSubmittingForApproval] = useState(false);
  const [showPriceErrors, setShowPriceErrors] = useState(false);
  const invalidPriceItems = items.filter((item) => !item.price || item.price <= 0);
  const requestInFlightRef = useRef(false);
  const mountedRef = useRef(false);
  const savedOrderRef = useRef<{ id: number; scope: SessionScope }>();
  const accountId = useUserStore((state) => state.user?.id);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const canAct = (scope: SessionScope) => mountedRef.current && isSessionCurrent(scope);
  const reopenSavedOrder = () => {
    const saved = savedOrderRef.current;
    if (!saved) return false;
    if (!canAct(saved.scope)) {
      savedOrderRef.current = undefined;
      return false;
    }
    finishPage(`/purchase/${saved.id}`);
    return true;
  };
  const hasKnownOrdinaryOrder = useMemo(() => {
    if (accountId === undefined) return false;
    try {
      return Boolean(ordinaryPurchaseRecovery.read(accountId)?.order);
    } catch {
      // 点击时重新读取并显示异常；这里只决定空表单能否返回已知单据。
      return false;
    }
  }, [accountId]);
  const canSaveDraft = hasKnownOrdinaryOrder || (Boolean(selectedSupplierId) && items.length > 0);
  const canSubmitPurchase = canSaveDraft;

  const buildPurchasePayload = (): CreatePurchasePayload => ({
    supplierId: selectedSupplierId,
    items: items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      price: item.price || 0,
      supplierId: selectedSupplierId,
      taxRate: Number(item.taxRate ?? 0) || 0,
    })),
    remark,
    paymentTerms,
    dueDate: dueDate ? dueDate.format("YYYY-MM-DD") : null,
  });

  const clearRecovery = (lease: OrdinaryPurchaseRecoveryLease) => {
    try {
      ordinaryPurchaseRecovery.clear(lease);
    } catch (error) {
      clientLogger.error("清理采购创建恢复记录失败:", error);
    }
  };

  const readOriginalOrder = async (lease: OrdinaryPurchaseRecoveryLease, scope: SessionScope) => {
    const identity = lease.order;
    if (!identity || !canAct(scope)) return null;
    const order = await purchaseService.getPurchaseDetail(identity.id);
    if (!canAct(scope)) return null;
    if (order.id !== identity.id || order.orderNo !== identity.orderNo) {
      throw new Error("采购单身份已变化，请核对原单");
    }
    return order;
  };

  const acquireOrdinaryOrder = async (scope: SessionScope | null): Promise<{
    order: PurchaseOrder;
    lease: OrdinaryPurchaseRecoveryLease;
    scope: SessionScope;
    source: "created" | "replayed" | "known";
  } | null> => {
    if (!scope || !useUserStore.getState().token) throw new Error("采购创建恢复需要当前账号");

    const readKnownOrder = async (
      lease: OrdinaryPurchaseRecoveryLease,
      source: "replayed" | "known",
    ) => {
      const order = await readOriginalOrder(lease, scope);
      return order ? { order, lease, scope, source } : null;
    };

    const saved = ordinaryPurchaseRecovery.read(scope.userId);
    if (saved?.order) return readKnownOrder(saved, "known");

    // 同一次点击的请求体只建一次，持久摘要和实际请求取同一份输入。
    const payload = buildPurchasePayload();
    const { lease, fresh } = await ordinaryPurchaseRecovery.acquire(scope.userId, payload);
    if (!canAct(scope)) return null;
    if (lease.order) return readKnownOrder(lease, "known");

    let response: Awaited<ReturnType<typeof purchaseService.createPurchase>>;
    try {
      response = await purchaseService.createPurchase(payload, {
        idempotencyKey: lease.key,
        sessionRevision: scope.revision,
      });
    } catch (error) {
      // 首次明确校验拒绝没有写入；待决重试的一般拒绝不能裁决此前是否已提交。
      if (
        isAxiosError<{ success?: boolean; message?: string }>(error) &&
        error.response?.data?.success === false &&
        ((fresh && error.response.status === 400) ||
          (error.response.status === 410 && error.response.data.message === "该请求对应的采购单已删除"))
      ) {
        clearRecovery(lease);
      }
      throw error;
    }
    if (!response.success || !response.data) {
      throw new Error(response.message || "采购单创建结果未确认，请按原输入重试");
    }
    const known = ordinaryPurchaseRecovery.rememberOrder(lease, response.data);
    if (!canAct(scope)) return null;
    if (!fresh) return readKnownOrder(known, "replayed");
    return { order: response.data, lease: known, scope, source: "created" };
  };

  const doSaveDraft = async () => {
    if (requestInFlightRef.current || reopenSavedOrder()) return;
    const scope = getSessionScope();
    requestInFlightRef.current = true;
    setSubmitting(true);
    try {
      const created = await acquireOrdinaryOrder(scope);
      if (created && canAct(created.scope)) {
        savedOrderRef.current = { id: created.order.id, scope: created.scope };
        if (created.source === "known" || created.order.status !== "draft") {
          finishPage(`/purchase/${created.order.id}`);
        } else {
          clearLocalPriceDraft();
          message.success("采购单已保存为草稿");
          finishPage("/purchase");
        }
        clearRecovery(created.lease);
      }
    } catch (error) {
      clientLogger.error("保存草稿失败:", error);
      if (
        mountedRef.current &&
        (!scope || isSessionCurrent(scope)) &&
        !isAxiosError(error)
      ) {
        message.error(error instanceof Error ? error.message : "采购单保存失败，请重试");
      }
    } finally {
      requestInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSaveDraft = async () => {
    if (requestInFlightRef.current || reopenSavedOrder()) return;
    if (hasKnownOrdinaryOrder) {
      await doSaveDraft();
      return;
    }
    if (items.length === 0) {
      message.error("请添加商品");
      return;
    }

    if (!selectedSupplierId) {
      message.error("请先选择采购供应商");
      return;
    }

    await doSaveDraft();
  };

  const handleSaveAndConfirm = async () => {
    if (requestInFlightRef.current) return;
    if (reopenSavedOrder()) return;

    if (!hasKnownOrdinaryOrder) {
      if (!selectedSupplierId) {
        message.error("请先选择采购供应商");
        return;
      }
      if (items.length === 0) {
        message.error("请添加商品");
        return;
      }
      if (invalidPriceItems.length > 0) {
        setShowPriceErrors(true);
        message.error("存在价格为0或未输入的商品，无法确认入库");
        onInvalidPrice?.(invalidPriceItems[0].productId);
        return;
      }
    }

    requestInFlightRef.current = true;
    setSubmittingForApproval(true);
    const scope = getSessionScope();
    try {
      const created = await acquireOrdinaryOrder(scope);
      if (!created || !canAct(created.scope)) return;
      const { order, lease, scope: activeScope, source } = created;
      const handoffOriginalOrder = (current: PurchaseOrder) => {
        if (current.status === "completed") {
          savedOrderRef.current = { id: current.id, scope: activeScope };
          if (source !== "known") clearLocalPriceDraft();
          message.success("已核实原采购单已确认入库");
          triggerTodoRefresh();
          finishPage(`/purchase/${current.id}`);
          clearRecovery(lease);
          return;
        }
        if (current.status === "draft") {
          message.warning("原采购单仍为草稿，请在详情核对后手动确认入库");
        } else {
          message.warning("原采购单状态已有变化，请在详情核对");
        }
        // 未核实入库时仅交接原单，保留恢复记录供下次查询。
        finishPage(`/purchase/${current.id}`);
      };

      if (source === "known" || order.status !== "draft") {
        handoffOriginalOrder(order);
        return;
      }
      try {
        const result = await purchaseService.confirmPurchase(order.id, order.orderNo);
        if (!canAct(activeScope)) return;
        if (result.success !== true) throw new Error(result.message || "确认入库失败");
      } catch (error) {
        if (!canAct(activeScope)) return;
        clientLogger.error("采购单已保存，确认入库未获成功回执:", error);
        if (!isAxiosError(error) && error instanceof Error) message.error(error.message);
        // 已经发送过确认，只读取同一单据，不自动再次发送确认。
        const current = await readOriginalOrder(lease, activeScope);
        if (current) handoffOriginalOrder(current);
        return;
      }

      savedOrderRef.current = { id: order.id, scope: activeScope };
      clearLocalPriceDraft();
      message.success("采购单已保存并确认");
      triggerTodoRefresh();
      finishPage("/purchase");
      clearRecovery(lease);
    } catch (error) {
      clientLogger.error("保存并确认采购单失败:", error);
      if (mountedRef.current && (!scope || isSessionCurrent(scope)) && !isAxiosError(error)) {
        message.error(error instanceof Error ? error.message : "采购单结果未确认，请核对原单");
      }
    } finally {
      requestInFlightRef.current = false;
      setSubmittingForApproval(false);
    }
  };

  return {
    submitting,
    submittingForApproval,
    showPriceErrors,
    invalidPriceItems,
    canSaveDraft,
    canSubmitPurchase,
    handleSaveDraft,
    handleSaveAndConfirm,
  };
}
