import { useState } from "react";
import { Form, Modal, message } from "antd";
import {
  financeService,
  type ReceivableStats as CustomerStat,
  type CustomerOrderSummary,
} from "../../services/finances";
import { clientLogger } from "../../utils/logger";
import { usePaymentOrders } from "./usePaymentOrders";
import { usePaymentSubmission } from "./usePaymentSubmission";

type FormValidationError = {
  errorFields?: unknown[];
};

const isFormValidationError = (error: unknown): error is FormValidationError =>
  typeof error === "object" && error !== null && "errorFields" in error;

export const useReceivableCollection = (
  canReceive: boolean,
  onSaved: () => void,
) => {
  const [receiveModalVisible, setReceiveModalVisible] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerStat | null>(
    null,
  );
  const paymentOrders = usePaymentOrders<CustomerOrderSummary>();
  const [selectedOrderIds, setSelectedOrderIds] = useState<number[]>([]);
  const [form] = Form.useForm();
  const { submitting, submitOnce } = usePaymentSubmission();

  const [currentReceiveAmount, setCurrentReceiveAmount] = useState<
    number | null
  >(null);
  const fetchCustomerOrders = (id: number) =>
    paymentOrders.load(() => financeService.getCustomerOrders(id));

  const handleReceive = (customer: CustomerStat) => {
    if (submitting) return;
    if (!canReceive) {
      message.warning("您没有收款权限");
      return;
    }
    setSelectedCustomer(customer);
    setSelectedOrderIds([]);
    setCurrentReceiveAmount(null);
    fetchCustomerOrders(customer.id);
    form.resetFields();
    setReceiveModalVisible(true);
  };

  const handleSubmitReceive = () =>
    submitOnce(async () => {
      if (!paymentOrders.canSubmit()) {
        message.warning("请等待订单加载成功后再提交");
        return;
      }
      try {
        if (!canReceive) {
          message.warning("您没有收款权限");
          return;
        }

        const values = await form.validateFields();

        if (!selectedCustomer) {
          message.error("请选择客户");
          return;
        }

        const res = await financeService.receivePayment({
          customerId: selectedCustomer.id,
          amount: values.amount,
          salesOrderIds: selectedOrderIds,
          paymentMethod: values.paymentMethod,
          remark: values.remark || "客户收款",
        });
        if (!res.success) {
          message.error(res.message || "收款失败");
          return;
        }
        const prepaymentAmount = res.data?.prepaymentAmount || 0;
        message.success(
          prepaymentAmount > 0
            ? `收款成功，其中 ¥${prepaymentAmount.toFixed(2)} 已记录为预收款`
            : "收款成功",
        );

        setReceiveModalVisible(false);
        onSaved();
      } catch (error: unknown) {
        clientLogger.error("收款错误:", error);
        // 如果是表单验证错误，不显示额外的错误消息
        if (isFormValidationError(error)) {
          return;
        }
        message.error("收款失败");
      }
    });

  const handleQuickReceiveAll = async (customer: CustomerStat) => {
    if (submitting) return;
    if (!canReceive) {
      message.warning("您没有收款权限");
      return;
    }

    if (customer.balance <= 0) {
      message.warning("该客户没有应收款");
      return;
    }

    Modal.confirm({
      title: "确认全额收款",
      content: `确定收取 ${customer.shortName || customer.name} 的全部应收款 ¥${customer.balance.toFixed(2)} 吗？`,
      onOk: () =>
        submitOnce(async () => {
          try {
            const res = await financeService.receivePayment({
              customerId: customer.id,
              amount: customer.balance,
              remark: "全额收款",
            });
            if (res.success) {
              message.success("收款成功");
              onSaved();
            } else {
              message.error(res.message || "收款失败");
            }
          } catch (_error) {
            message.error("收款失败");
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
    setReceiveModalVisible(false);
  };

  return {
    open: handleReceive,
    quick: handleQuickReceiveAll,
    submit: handleSubmitReceive,
    close,
    visible: receiveModalVisible,
    selectedCustomer,
    paymentOrders,
    selectedOrderIds,
    setSelectedOrderIds,
    selectedOrdersTotal,
    form,
    submitting,
    currentReceiveAmount,
    setCurrentReceiveAmount,
  };
};
