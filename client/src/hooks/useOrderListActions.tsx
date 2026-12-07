import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, message } from "antd";
import type { ApiResponse } from "../services/api";
import { clientLogger } from "../utils/logger";

type OrderIdentity = { id: number; orderNo: string };
type ActionKind = "confirm" | "cancel" | "delete";
type ConfirmOrderTarget = {
  orderNo: string;
  canSubmit: () => boolean;
  presentation?: Readonly<{ label: string; description: string }>;
};
type Confirmation =
  | { action: "cancel" | "delete"; order: OrderIdentity }
  | ({ action: "confirm"; order: OrderIdentity } & Omit<ConfirmOrderTarget, "orderNo">);
interface OrderListActionsOptions {
  kind: "sales" | "purchase";
  confirm: (id: number, expectedOrderNo?: string) => Promise<ApiResponse>;
  cancel: (id: number) => Promise<ApiResponse>;
  delete: (id: number) => Promise<ApiResponse>;
  refresh: () => void | Promise<void>;
}

// 同一单据的作废、删除、出入库互斥；确认弹窗保留失败现场，便于重试。
export function useOrderListActions(options: OrderListActionsOptions) {
  const [messageApi, messageContext] = message.useMessage();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const confirmationRef = useRef<Confirmation | null>(null);
  const inFlight = useRef(new Set<number>());
  const [runningIds, setRunningIds] = useState<ReadonlySet<number>>(new Set());
  const mounted = useRef(true);
  const refreshRef = useRef(options.refresh);
  useEffect(() => {
    refreshRef.current = options.refresh;
  }, [options.refresh]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const orderLabel = options.kind === "sales" ? "销售单" : "采购单";
  const confirmLabel = options.kind === "sales" ? "出库" : "入库";

  const run = useCallback(
    async (
      id: number,
      action: ActionKind,
      expectedOrderNo?: string,
      customConfirmLabel?: string,
    ) => {
      if (inFlight.current.has(id)) return false;
      inFlight.current.add(id);
      setRunningIds(new Set(inFlight.current));
      const actionLabel =
        action === "confirm"
          ? customConfirmLabel ?? confirmLabel
          : action === "cancel"
            ? "作废"
            : "删除";
      try {
        const response =
          action === "confirm" && expectedOrderNo !== undefined
            ? await options.confirm(id, expectedOrderNo)
            : await options[action](id);
        if (!mounted.current) return false;
        if (!response.success) {
          messageApi.error(response.message || `${actionLabel}失败，请重试`);
          return false;
        }
        messageApi.success(response.message || `${actionLabel}成功`);
        void refreshRef.current();
        return true;
      } catch (error) {
        if (mounted.current) {
          clientLogger.error(`${orderLabel}${actionLabel}失败:`, error);
          messageApi.error(
            error instanceof Error
              ? error.message
              : `${actionLabel}失败，请稍后重试`,
          );
        }
        return false;
      } finally {
        inFlight.current.delete(id);
        if (mounted.current) setRunningIds(new Set(inFlight.current));
      }
    },
    [confirmLabel, messageApi, options, orderLabel],
  );

  const openConfirmation = (next: Confirmation) => {
    if (inFlight.current.has(next.order.id) || confirmationRef.current) return;
    confirmationRef.current = next;
    setConfirmation(next);
  };
  const closeConfirmation = () => {
    if (
      confirmationRef.current &&
      inFlight.current.has(confirmationRef.current.order.id)
    )
      return;
    confirmationRef.current = null;
    setConfirmation(null);
  };
  const submitting = Boolean(
    confirmation && runningIds.has(confirmation.order.id),
  );
  const confirming = confirmation?.action === "confirm";
  const deleting = confirmation?.action === "delete";
  const presentation = confirming ? confirmation.presentation : undefined;
  const confirmText = presentation?.label ?? `确认${confirmLabel}`;
  const dialogAction = deleting ? "删除" : "作废";
  const confirmationModal = (
    <>
      {messageContext}
      <Modal
        title={confirming ? confirmText : `${dialogAction}${orderLabel}`}
        open={Boolean(confirmation)}
        okText={confirming ? confirmText : `确认${dialogAction}`}
        okButtonProps={{ danger: !confirming }}
        cancelText="继续保留"
        cancelButtonProps={{ disabled: submitting }}
        confirmLoading={submitting}
        closable={!submitting}
        keyboard={!submitting}
        maskClosable={false}
        onCancel={closeConfirmation}
        onOk={async () => {
          const current = confirmationRef.current;
          if (!current) return;
          const isConfirm = current.action === "confirm";
          if (isConfirm && !current.canSubmit()) {
            messageApi.warning("当前会话或权限已变化，请重新打开单据操作");
            return;
          }
          if (
            await run(
              current.order.id,
              current.action,
              isConfirm ? current.order.orderNo : undefined,
              isConfirm ? current.presentation?.label : undefined,
            )
          ) {
            closeConfirmation();
          }
        }}
      >
        <p>
          {orderLabel}：<strong>{confirmation?.order.orderNo}</strong>
        </p>
        <p>
          {confirming
            ? presentation?.description ?? `确认后按此${orderLabel}办理${confirmLabel}。`
            : deleting
              ? `删除后${orderLabel}及关联明细将被移除，此操作不可恢复。`
              : options.kind === "sales"
                ? "作废后保留单据与明细，不能再确认出库。"
                : "作废后保留单据与明细，不能再确认入库。"}
        </p>
      </Modal>
    </>
  );

  return {
    confirmOrder: (id: number, target?: ConfirmOrderTarget) => {
      if (target) {
        openConfirmation({
          action: "confirm",
          order: { id, orderNo: target.orderNo },
          canSubmit: target.canSubmit,
          presentation: target.presentation,
        });
        return;
      }
      if (confirmationRef.current?.order.id === id) return;
      void run(id, "confirm");
    },
    cancelOrder: (order: OrderIdentity) => openConfirmation({ order, action: "cancel" }),
    deleteOrder: (order: OrderIdentity) => openConfirmation({ order, action: "delete" }),
    isLocked: (id: number) =>
      runningIds.has(id) || confirmation?.order.id === id,
    isRunning: (id: number) => runningIds.has(id),
    confirmationModal,
  };
}
