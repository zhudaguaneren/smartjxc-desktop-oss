import { useState } from "react";
import { Form, Modal, message } from "antd";
import {
  financeService,
  type PayableStats as SupplierStat,
  type SupplierOrderSummary,
} from "../../services/finances";
import { clientLogger } from "../../utils/logger";
import { usePaymentOrders } from "./usePaymentOrders";
import { usePaymentSubmission } from "./usePaymentSubmission";

type FormValidationError = {
  errorFields?: unknown[];
};

const isFormValidationError = (error: unknown): error is FormValidationError =>
  typeof error === "object" && error !== null && "errorFields" in error;

export const usePayablePayment = (canPay: boolean, onSaved: () => void) => {
  const [payModalVisible, setPayModalVisible] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierStat | null>(
    null,
  );
  const paymentOrders = usePaymentOrders<SupplierOrderSummary>();
  const [selectedOrderIds, setSelectedOrderIds] = useState<number[]>([]);
  const [form] = Form.useForm();
  const { submitting, submitOnce } = usePaymentSubmission();

  const fetchSupplierOrders = (id: number) =>
    paymentOrders.load(() => financeService.getSupplierOrders(id));

  const handlePay = (supplier: SupplierStat) => {
    if (submitting) return;
    if (!canPay) {
      message.warning("您没有付款权限");
      return;
    }
    setSelectedSupplier(supplier);
    setSelectedOrderIds([]);
    fetchSupplierOrders(supplier.id);
    form.resetFields();
    // 设置供应商默认的付款方式
    form.setFieldsValue({
      paymentMethod: supplier.paymentMethod || "public_transfer",
    });
    setPayModalVisible(true);
  };

  const handleSubmitPay = () =>
    submitOnce(async () => {
      if (!paymentOrders.canSubmit()) {
        message.warning("请等待订单加载成功后再提交");
        return;
      }
      try {
        if (!canPay) {
          message.warning("您没有付款权限");
          return;
        }

        const values = await form.validateFields();

        if (!selectedSupplier) {
          message.error("请选择供应商");
          return;
        }

        const res = await financeService.makePayment({
          supplierId: selectedSupplier.id,
          amount: values.amount,
          purchaseOrderIds: selectedOrderIds,
          paymentMethod: values.paymentMethod,
          remark: values.remark || "供应商付款",
        });
        if (!res.success) {
          message.error(res.message || "付款失败");
          return;
        }
        const prepaymentAmount = res.data?.prepaymentAmount || 0;
        message.success(
          prepaymentAmount > 0
            ? `付款成功，其中 ¥${prepaymentAmount.toFixed(2)} 已记录为预付款`
            : "付款成功",
        );

        setPayModalVisible(false);
        onSaved();
      } catch (error: unknown) {
        clientLogger.error("付款错误:", error);
        // 如果是表单验证错误，不显示额外的错误消息
        if (isFormValidationError(error)) {
          return;
        }
        message.error("付款失败");
      }
    });

  const handleQuickPayAll = async (supplier: SupplierStat) => {
    if (submitting) return;
    if (!canPay) {
      message.warning("您没有付款权限");
      return;
    }

    if (supplier.balance <= 0) {
      message.warning("该供应商没有应付款");
      return;
    }

    Modal.confirm({
      title: "确认全额付款",
      content: `确定支付 ${supplier.name} 的全部应付款 ¥${supplier.balance.toFixed(2)} 吗？`,
      onOk: () =>
        submitOnce(async () => {
          try {
            const res = await financeService.makePayment({
              supplierId: supplier.id,
              amount: supplier.balance,
              remark: "全额付款",
            });
            if (res.success) {
              message.success("付款成功");
              onSaved();
            } else {
              message.error(res.message || "付款失败");
            }
          } catch (_error) {
            message.error("付款失败");
          }
        }),
    });
  };

  const selectedOrdersTotal =
    selectedOrderIds.reduce((sum, orderId) => {
      const order = paymentOrders.orders.find((o) => o.id === orderId);
      return sum + Math.round((order?.pendingAmount ?? 0) * 100);
    }, 0) / 100;

  const close = () => {
    if (submitting) return;
    paymentOrders.reset();
    setPayModalVisible(false);
  };

  return {
    open: handlePay,
    quick: handleQuickPayAll,
    submit: handleSubmitPay,
    close,
    visible: payModalVisible,
    selectedSupplier,
    paymentOrders,
    selectedOrderIds,
    setSelectedOrderIds,
    selectedOrdersTotal,
    form,
    submitting,
  };
};
