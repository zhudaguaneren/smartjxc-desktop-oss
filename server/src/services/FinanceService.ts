import { lockFinanceOrders } from './financeOrderLocks';
import { rollbackTransactionSafely } from './transactionService';
import { claimMutationRequest, completeMutationRequest } from './mutationRequestIdempotency';
import { isRetiredSettlementSalesOrder } from '../utils/managedSalesOrder';
import { isCustomerFundSalesOrder } from '../../../shared/constants/sales-order-types.runtime.js';
import { Op, Transaction } from 'sequelize';
import Decimal from 'decimal.js';
import {
  claimFinancePaymentRequest,
  normalizeFinancePaymentKey,
} from './financePaymentIdempotency';
import type { PaymentAllocationResponse } from '../../../shared/contracts/finance-payments';
import { assertPaymentBalanceRange, normalizePaymentAmount } from '../utils/paymentAmount';
import sequelize from '../config/database';
import { Customer, FinanceLog, PurchaseItem, PurchaseOrder, SalesOrder, Supplier } from '../models';
import {
  allocatePaymentToOrders,
  calcBalanceAfterReturn,
  calcOrderEffectiveAmount,
  calcPendingAmount,
  calcReceivableBalance,
  calcRefundDue,
  calculateItemsTotal,
  sumMoney,
} from '../utils/financeCalculation';
import {
  getPurchaseOrderSupplierBaseAmount,
  getPurchaseOrderSupplierReturnedAmount,
} from '../utils/financeRecognition';
import {
  lockCustomersInAscendingOrder,
  lockSuppliersInAscendingOrder,
} from '../utils/transactionLockOrder';
import {
  reconcileLegacySettlement,
  type LegacySettlementOrderResult,
} from './legacySettlementReconciliationService';

type PaymentInput = {
  amount: number;
  remark?: string;
  paymentMethod?: string;
  operatorId?: number;
  idempotencyKey?: unknown;
};

type CustomerPaymentInput = PaymentInput & {
  customerId: number;
  salesOrderId?: number;
  salesOrderIds?: number[];
};

type CustomerPaymentOptions = {
  transaction?: Transaction;
  excludeCustomerFundOrders?: boolean;
};

type SupplierPaymentInput = PaymentInput & {
  supplierId: number;
  purchaseOrderId?: number;
  purchaseOrderIds?: number[];
};

type CustomerRefundInput = PaymentInput & {
  customerId: number;
  salesOrderId: number;
};

type SupplierRefundInput = PaymentInput & {
  supplierId: number;
  purchaseOrderId: number;
};

type CustomerOrderAllocation = {
  order: SalesOrder;
  amount: number;
};

type SupplierOrderAllocation = {
  order: PurchaseOrder;
  amount: number;
};

type PrepaymentInput = PaymentInput & {
  targetId: number;
};

type ExtraCostsInput = {
  businessFee?: number;
  taxCost?: number;
  transportationCost?: number;
};

type ReceivableReversalInput = {
  customerId: number;
  amount: number;
  salesOrderId: number;
  operatorId: number;
  reason?: string;
  transaction: Transaction;
};

const assertPositiveAmount = (amount: number): void => {
  normalizePaymentAmount(amount);
};

const createHttpError = (status: number, message: string): Error & { status?: number } => {
  const error = new Error(message) as Error & { status?: number };
  error.status = status;
  return error;
};

const assertSelectedOrderIds = (singleId: unknown, selectedIds: unknown): void => {
  if (selectedIds === undefined) return;
  if (singleId !== undefined) {
    throw createHttpError(400, '单订单 ID 与订单数组不能同时提供');
  }
  if (
    !Array.isArray(selectedIds) ||
    selectedIds.length > 1000 ||
    selectedIds.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(selectedIds).size !== selectedIds.length
  ) {
    throw createHttpError(400, '订单数组必须包含不重复的正整数 ID，最多 1000 个');
  }
};

const sortOrdersByCreatedAtThenId = <
  Order extends {
    id: number;
    createdAt?: Date;
    dueDate?: string;
  },
>(
  orders: Order[],
): Order[] =>
  [...orders].sort((left, right) => {
    const leftDueDate = left.dueDate ? new Date(left.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    const rightDueDate = right.dueDate
      ? new Date(right.dueDate).getTime()
      : Number.MAX_SAFE_INTEGER;
    const dueDateDifference = leftDueDate - rightDueDate;
    if (dueDateDifference) return dueDateDifference;
    const createdAtDifference =
      new Date(left.createdAt ?? 0).getTime() - new Date(right.createdAt ?? 0).getTime();
    return createdAtDifference || left.id - right.id;
  });

export class FinanceService {
  calculateTotal(items: { price: number; quantity: number }[]): number {
    return calculateItemsTotal(items);
  }

  async recordReceivable(
    customerId: number,
    amount: number,
    refId: number,
    operatorId: number,
    transaction: Transaction,
    isReturn: boolean = false,
  ): Promise<void> {
    const [customer] = await lockCustomersInAscendingOrder([customerId], transaction);
    if (!customer) throw new Error('Customer not found');

    customer.balance = calcReceivableBalance(customer.balance, amount, isReturn);
    await customer.save({ transaction });

    await FinanceLog.create(
      {
        type: 'receivable',
        targetType: 'customer',
        targetId: customerId,
        amount: isReturn ? -amount : amount,
        remark: isReturn ? `销售退货 - 销售单 #${refId}` : `销售应收 - 销售单 #${refId}`,
        createdBy: operatorId,
        refType: isReturn ? 'sales_return' : 'sales_order',
        refId,
      },
      { transaction },
    );
  }

  async reverseReceivable(input: ReceivableReversalInput): Promise<void> {
    assertPositiveAmount(input.amount);
    const [customer] = await lockCustomersInAscendingOrder([input.customerId], input.transaction);
    if (!customer) throw createHttpError(404, '客户不存在');

    customer.balance = calcReceivableBalance(customer.balance, input.amount, true);
    await customer.save({ transaction: input.transaction });
    await FinanceLog.create(
      {
        type: 'receivable',
        targetType: 'customer',
        targetId: input.customerId,
        amount: -Number(input.amount),
        remark: `抵账销售作废应收反冲 - 销售单 #${input.salesOrderId}${input.reason ? `，原因：${input.reason}` : ''}`,
        createdBy: input.operatorId,
        refType: 'advance_settlement_cancel',
        refId: input.salesOrderId,
      },
      { transaction: input.transaction },
    );
  }

  async recordPayable(
    supplierId: number,
    amount: number,
    refId: number,
    operatorId: number,
    transaction: Transaction,
    isReturn: boolean = false,
    remark?: string,
    refType?: 'purchase_order' | 'purchase_return',
  ): Promise<void> {
    const [supplier] = await lockSuppliersInAscendingOrder([supplierId], transaction);
    if (!supplier) throw createHttpError(400, `供应商ID ${supplierId} 不存在，无法完成操作`);

    supplier.balance = calcReceivableBalance(supplier.balance, amount, isReturn);
    await supplier.save({ transaction });

    await FinanceLog.create(
      {
        type: 'payable',
        targetType: 'supplier',
        targetId: supplierId,
        amount: isReturn ? -amount : amount,
        remark:
          remark || (isReturn ? `采购退货 - 采购单 #${refId}` : `采购应付 - 采购单 #${refId}`),
        createdBy: operatorId,
        refType: refType || (isReturn ? 'purchase_return' : 'purchase_order'),
        refId,
      },
      { transaction },
    );
  }

  receiveOrdinaryCustomerPayment(input: CustomerPaymentInput): Promise<PaymentAllocationResponse> {
    return this.receiveCustomerPayment(input, { excludeCustomerFundOrders: true });
  }

  async receiveCustomerPayment(
    input: CustomerPaymentInput,
    options: CustomerPaymentOptions = {},
  ): Promise<PaymentAllocationResponse> {
    input = { ...input, amount: normalizePaymentAmount(input.amount) };
    assertSelectedOrderIds(input.salesOrderId, input.salesOrderIds);
    const paymentIdentity = {
      ...input,
      action: 'receive' as const,
      targetId: input.customerId,
      orderId: input.salesOrderId,
      orderIds: input.salesOrderIds,
    };
    normalizeFinancePaymentKey(paymentIdentity);
    const existingCustomer = await Customer.findByPk(input.customerId, {
      transaction: options.transaction,
    });
    if (!existingCustomer) {
      throw createHttpError(404, '客户不存在');
    }

    const t = options.transaction ?? (await sequelize.transaction());

    try {
      const idempotency = await claimFinancePaymentRequest(paymentIdentity, t);
      if (idempotency.replay) {
        if (!options.transaction) await t.commit();
        return idempotency.replay;
      }
      const orderAllocations = await this.prepareCustomerPayment(input, t, options);
      const [customer] = await lockCustomersInAscendingOrder([input.customerId], t);
      if (!customer) {
        throw createHttpError(404, '客户不存在');
      }

      const nextBalance = assertPaymentBalanceRange(
        calcPendingAmount(customer.balance, input.amount),
      );

      for (const allocation of orderAllocations) {
        allocation.order.receivedAmount = sumMoney([
          allocation.order.receivedAmount,
          allocation.amount,
        ]);
        await allocation.order.save({ transaction: t });
      }
      const allocatedOrders = orderAllocations.map(({ order, amount }) => ({
        orderId: order.id,
        orderNo: order.orderNo,
        amount,
      }));

      customer.balance = nextBalance;
      await customer.save({ transaction: t });

      for (const allocation of allocatedOrders) {
        await FinanceLog.create(
          {
            type: 'receive',
            targetType: 'customer',
            targetId: input.customerId,
            amount: allocation.amount,
            paymentMethod: input.paymentMethod,
            remark: input.remark || `客户收款(${allocation.orderNo})`,
            createdBy: input.operatorId,
            refType: 'sales_order',
            refId: allocation.orderId,
          },
          { transaction: t },
        );
      }

      const prepaymentAmount = calcPendingAmount(
        input.amount,
        sumMoney(allocatedOrders.map((allocation) => allocation.amount)),
      );
      if (prepaymentAmount > 0) {
        await FinanceLog.create(
          {
            type: 'receive',
            targetType: 'customer',
            targetId: input.customerId,
            amount: prepaymentAmount,
            paymentMethod: input.paymentMethod,
            remark: input.remark || '客户收款余款转预收',
            createdBy: input.operatorId,
            refType: 'customer_prepayment',
          },
          { transaction: t },
        );
      }

      const result = { allocatedOrders, prepaymentAmount };
      if (idempotency.request) {
        idempotency.request.resultJson = result;
        await idempotency.request.save({ transaction: t });
      }
      if (!options.transaction) await t.commit();
      return result;
    } catch (error) {
      if (!options.transaction) await rollbackTransactionSafely(t);
      throw error;
    }
  }

  async paySupplier(input: SupplierPaymentInput): Promise<PaymentAllocationResponse> {
    input = { ...input, amount: normalizePaymentAmount(input.amount) };
    assertSelectedOrderIds(input.purchaseOrderId, input.purchaseOrderIds);
    const paymentIdentity = {
      ...input,
      action: 'pay' as const,
      targetId: input.supplierId,
      orderId: input.purchaseOrderId,
      orderIds: input.purchaseOrderIds,
    };
    normalizeFinancePaymentKey(paymentIdentity);
    const existingSupplier = await Supplier.findByPk(input.supplierId);
    if (!existingSupplier) {
      throw createHttpError(404, '供应商不存在');
    }

    const t = await sequelize.transaction();

    try {
      const idempotency = await claimFinancePaymentRequest(paymentIdentity, t);
      if (idempotency.replay) {
        await t.commit();
        return idempotency.replay;
      }
      const orderAllocations = await this.prepareSupplierPayment(input, t);
      const [supplier] = await lockSuppliersInAscendingOrder([input.supplierId], t);
      if (!supplier) {
        throw createHttpError(404, '供应商不存在');
      }

      const nextBalance = assertPaymentBalanceRange(
        calcPendingAmount(supplier.balance, input.amount),
      );

      for (const allocation of orderAllocations) {
        allocation.order.paidAmount = sumMoney([allocation.order.paidAmount, allocation.amount]);
        await allocation.order.save({ transaction: t });
      }
      const allocatedOrders = orderAllocations.map(({ order, amount }) => ({
        orderId: order.id,
        orderNo: order.orderNo,
        amount,
      }));

      supplier.balance = nextBalance;
      await supplier.save({ transaction: t });

      for (const allocation of allocatedOrders) {
        await FinanceLog.create(
          {
            type: 'pay',
            targetType: 'supplier',
            targetId: input.supplierId,
            amount: allocation.amount,
            paymentMethod: input.paymentMethod,
            remark: input.remark || `供应商付款(${allocation.orderNo})`,
            createdBy: input.operatorId,
            refType: 'purchase_order',
            refId: allocation.orderId,
          },
          { transaction: t },
        );
      }

      const prepaymentAmount = calcPendingAmount(
        input.amount,
        sumMoney(allocatedOrders.map((allocation) => allocation.amount)),
      );
      if (prepaymentAmount > 0) {
        await FinanceLog.create(
          {
            type: 'pay',
            targetType: 'supplier',
            targetId: input.supplierId,
            amount: prepaymentAmount,
            paymentMethod: input.paymentMethod,
            remark: input.remark || '供应商付款余款转预付',
            createdBy: input.operatorId,
            refType: 'supplier_prepayment',
          },
          { transaction: t },
        );
      }

      const result = { allocatedOrders, prepaymentAmount };
      if (idempotency.request) {
        idempotency.request.resultJson = result;
        await idempotency.request.save({ transaction: t });
      }
      await t.commit();
      return result;
    } catch (error) {
      await rollbackTransactionSafely(t);
      throw error;
    }
  }

  async refundCustomer(input: CustomerRefundInput): Promise<{ replayed?: true }> {
    input = { ...input, amount: normalizePaymentAmount(input.amount) };
    const t = await sequelize.transaction();
    try {
      const idempotency = await claimMutationRequest(
        {
          action: 'customer_refund',
          targetId: input.customerId,
          operatorId: input.operatorId,
          idempotencyKey: input.idempotencyKey,
          payload: {
            orderId: input.salesOrderId,
            amount: input.amount,
            remark: input.remark,
            paymentMethod: input.paymentMethod,
          },
        },
        t,
      );
      if (idempotency.replay) {
        await t.commit();
        return { replayed: true };
      }
      const orders = await this.lockCustomerSettlementOrders(
        input.customerId,
        t,
        input.salesOrderId,
      );
      const order = orders.find((candidate) => candidate.id === input.salesOrderId);
      if (!order) throw createHttpError(404, '销售单不存在');
      if (isRetiredSettlementSalesOrder(order)) {
        throw createHttpError(400, '独立抵账销售已停用，不能继续收退款');
      }
      if (order.orderType === 'customer_fund' || order.orderType === 'customer_fund_overage') {
        throw createHttpError(400, '机动费关联金融子单请从机动费台账办理退款');
      }
      if (Number(order.customerId) !== Number(input.customerId)) {
        throw createHttpError(400, '销售单不属于该客户');
      }
      const [customer] = await lockCustomersInAscendingOrder([input.customerId], t);
      if (!customer) throw createHttpError(404, '客户不存在');

      const settlement = await this.reconcileCustomerOrders(
        orders.filter((candidate) => Number(candidate.customerId) === Number(input.customerId)),
        input.customerId,
        t,
      );
      const settledAmount = settlement.get(order.id)?.settledAmount ?? 0;
      const refundableAmount = calcRefundDue({
        receivedAmount: settledAmount,
        totalAmount: order.totalAmount,
        returnedAmount: order.returnedAmount,
      });
      if (new Decimal(input.amount).gt(refundableAmount)) {
        throw createHttpError(400, `退款金额不能超过可退金额 ¥${refundableAmount.toFixed(2)}`);
      }

      order.receivedAmount = calcPendingAmount(settledAmount, input.amount);
      customer.balance = assertPaymentBalanceRange(sumMoney([customer.balance, input.amount]));
      await order.save({ transaction: t });
      await customer.save({ transaction: t });
      await FinanceLog.create(
        {
          type: 'pay',
          targetType: 'customer',
          targetId: input.customerId,
          amount: Number(input.amount),
          paymentMethod: input.paymentMethod,
          remark: input.remark || `客户退款(${order.orderNo})`,
          createdBy: input.operatorId,
          refType: 'sales_refund',
          refId: order.id,
        },
        { transaction: t },
      );
      await completeMutationRequest(
        idempotency.request,
        { orderId: order.id, orderNo: order.orderNo, amount: input.amount },
        t,
      );
      await t.commit();
      return {};
    } catch (error) {
      await rollbackTransactionSafely(t);
      throw error;
    }
  }

  async refundSupplier(input: SupplierRefundInput): Promise<{ replayed?: true }> {
    input = { ...input, amount: normalizePaymentAmount(input.amount) };
    const t = await sequelize.transaction();
    try {
      const idempotency = await claimMutationRequest(
        {
          action: 'supplier_refund',
          targetId: input.supplierId,
          operatorId: input.operatorId,
          idempotencyKey: input.idempotencyKey,
          payload: {
            orderId: input.purchaseOrderId,
            amount: input.amount,
            remark: input.remark,
            paymentMethod: input.paymentMethod,
          },
        },
        t,
      );
      if (idempotency.replay) {
        await t.commit();
        return { replayed: true };
      }
      const orders = await this.lockSupplierSettlementOrders(
        input.supplierId,
        t,
        input.purchaseOrderId,
      );
      const order = orders.find((candidate) => candidate.id === input.purchaseOrderId);
      if (!order) throw createHttpError(404, '采购单不存在');
      const recognizedOrder = order;
      const supplierBase = getPurchaseOrderSupplierBaseAmount(recognizedOrder, input.supplierId);
      if (supplierBase <= 0) {
        throw createHttpError(400, '采购单不属于该供应商');
      }
      const [supplier] = await lockSuppliersInAscendingOrder([input.supplierId], t);
      if (!supplier) throw createHttpError(404, '供应商不存在');

      const settlement = await this.reconcileSupplierOrders(orders, input.supplierId, t);
      const settledAmount = settlement.get(order.id)?.settledAmount ?? 0;
      const refundableAmount = calcRefundDue({
        receivedAmount: settledAmount,
        totalAmount: supplierBase,
        returnedAmount: getPurchaseOrderSupplierReturnedAmount(recognizedOrder, input.supplierId),
      });
      if (new Decimal(input.amount).gt(refundableAmount)) {
        throw createHttpError(400, `退款金额不能超过可退金额 ¥${refundableAmount.toFixed(2)}`);
      }

      order.paidAmount = calcPendingAmount(order.paidAmount, input.amount);
      supplier.balance = assertPaymentBalanceRange(sumMoney([supplier.balance, input.amount]));
      await order.save({ transaction: t });
      await supplier.save({ transaction: t });
      await FinanceLog.create(
        {
          type: 'receive',
          targetType: 'supplier',
          targetId: input.supplierId,
          amount: Number(input.amount),
          paymentMethod: input.paymentMethod,
          remark: input.remark || `供应商退款(${order.orderNo})`,
          createdBy: input.operatorId,
          refType: 'purchase_refund',
          refId: order.id,
        },
        { transaction: t },
      );
      await completeMutationRequest(
        idempotency.request,
        { orderId: order.id, orderNo: order.orderNo, amount: input.amount },
        t,
      );
      await t.commit();
      return {};
    } catch (error) {
      await rollbackTransactionSafely(t);
      throw error;
    }
  }

  async recordCustomerPrepayment(input: PrepaymentInput): Promise<{ replayed?: true }> {
    input = { ...input, amount: normalizePaymentAmount(input.amount) };
    const identity = { ...input, action: 'receive' as const, purpose: 'prepayment' as const };
    normalizeFinancePaymentKey(identity);
    const t = await sequelize.transaction();

    try {
      const idempotency = await claimFinancePaymentRequest(identity, t);
      if (idempotency.replay) {
        await t.commit();
        return { replayed: true };
      }
      const [customer] = await lockCustomersInAscendingOrder([input.targetId], t);
      if (!customer) {
        throw createHttpError(404, '客户不存在');
      }

      customer.balance = assertPaymentBalanceRange(
        calcPendingAmount(customer.balance, input.amount),
      );
      await customer.save({ transaction: t });
      await FinanceLog.create(
        {
          type: 'receive',
          targetType: 'customer',
          targetId: input.targetId,
          amount: Number(input.amount),
          remark: input.remark || '客户预付款',
          createdBy: input.operatorId,
          refType: 'customer_prepayment',
        },
        { transaction: t },
      );

      if (idempotency.request) {
        idempotency.request.resultJson = { allocatedOrders: [], prepaymentAmount: input.amount };
        await idempotency.request.save({ transaction: t });
      }
      await t.commit();
      return {};
    } catch (error) {
      await rollbackTransactionSafely(t);
      throw error;
    }
  }

  async recordSupplierPrepayment(input: PrepaymentInput): Promise<{ replayed?: true }> {
    input = { ...input, amount: normalizePaymentAmount(input.amount) };
    const identity = { ...input, action: 'pay' as const, purpose: 'prepayment' as const };
    normalizeFinancePaymentKey(identity);
    const t = await sequelize.transaction();

    try {
      const idempotency = await claimFinancePaymentRequest(identity, t);
      if (idempotency.replay) {
        await t.commit();
        return { replayed: true };
      }
      const [supplier] = await lockSuppliersInAscendingOrder([input.targetId], t);
      if (!supplier) {
        throw createHttpError(404, '供应商不存在');
      }

      supplier.balance = assertPaymentBalanceRange(
        calcPendingAmount(supplier.balance, input.amount),
      );
      await supplier.save({ transaction: t });
      await FinanceLog.create(
        {
          type: 'pay',
          targetType: 'supplier',
          targetId: input.targetId,
          amount: Number(input.amount),
          remark: input.remark || '供应商预付款',
          createdBy: input.operatorId,
          refType: 'supplier_prepayment',
        },
        { transaction: t },
      );

      if (idempotency.request) {
        idempotency.request.resultJson = { allocatedOrders: [], prepaymentAmount: input.amount };
        await idempotency.request.save({ transaction: t });
      }
      await t.commit();
      return {};
    } catch (error) {
      await rollbackTransactionSafely(t);
      throw error;
    }
  }

  async updateSalesOrderExtraCosts(orderId: number, input: ExtraCostsInput): Promise<void> {
    const order = await SalesOrder.findByPk(orderId);
    if (!order) {
      throw createHttpError(404, '订单不存在');
    }

    if (isRetiredSettlementSalesOrder(order)) {
      throw createHttpError(400, '独立抵账销售已停用，不能修改销售费用');
    }
    if (isCustomerFundSalesOrder(order.orderType)) {
      throw createHttpError(400, '机动费财务单不支持录入商品销售费用');
    }

    if (input.businessFee !== undefined) order.businessFee = Number(input.businessFee);
    if (input.taxCost !== undefined) order.taxCost = Number(input.taxCost);
    if (input.transportationCost !== undefined) {
      order.transportationCost = Number(input.transportationCost);
    }

    await order.save();
  }

  private async lockCustomerSettlementOrders(
    customerId: number,
    transaction: Transaction,
    requiredOrderId?: number,
    requiredOrderIds: number[] = [],
  ): Promise<SalesOrder[]> {
    const candidates = await SalesOrder.findAll({
      attributes: ['id'],
      where: { customerId },
      order: [
        ['createdAt', 'ASC'],
        ['id', 'ASC'],
      ],
      transaction,
    });
    const ids = candidates.map((order) => order.id);
    if (requiredOrderId !== undefined) ids.push(requiredOrderId);
    ids.push(...requiredOrderIds);
    const orders = await lockFinanceOrders<SalesOrder>(SalesOrder, ids, transaction);
    await lockCustomersInAscendingOrder([customerId], transaction);
    return orders;
  }

  private async lockSupplierSettlementOrders(
    supplierId: number,
    transaction: Transaction,
    requiredOrderId?: number,
    requiredOrderIds: number[] = [],
  ): Promise<PurchaseOrder[]> {
    const supplierItems = await PurchaseItem.findAll({
      where: { supplierId },
      attributes: ['orderId'],
      transaction,
    });
    const primaryOrders = await PurchaseOrder.findAll({
      attributes: ['id'],
      where: { supplierId },
      order: [
        ['createdAt', 'ASC'],
        ['id', 'ASC'],
      ],
      transaction,
    });
    const ids = [
      ...primaryOrders.map((order) => order.id),
      ...supplierItems.map((item) => Number(item.orderId)),
    ];
    if (requiredOrderId !== undefined) ids.push(requiredOrderId);
    ids.push(...requiredOrderIds);
    const orders = await lockFinanceOrders<PurchaseOrder>(PurchaseOrder, ids, transaction);
    // 订单头锁等待期间明细可能被更新，这里必须读当前行，不能沿用候选查询的 RR 快照。
    const items =
      orders.length > 0
        ? await PurchaseItem.findAll({
            where: { orderId: { [Op.in]: orders.map((order) => order.id) } },
            transaction,
            lock: transaction.LOCK.UPDATE,
            order: [['id', 'ASC']],
          })
        : [];
    const itemsByOrderId = new Map<number, PurchaseItem[]>();
    for (const item of items) {
      const group = itemsByOrderId.get(item.orderId) ?? [];
      group.push(item);
      itemsByOrderId.set(item.orderId, group);
    }
    for (const order of orders) {
      Object.assign(order, { items: itemsByOrderId.get(order.id) ?? [] });
    }
    await lockSuppliersInAscendingOrder([supplierId], transaction);
    return orders;
  }

  private async prepareCustomerPayment(
    input: CustomerPaymentInput,
    transaction: Transaction,
    options: CustomerPaymentOptions = {},
  ): Promise<CustomerOrderAllocation[]> {
    const lockedOrders = await this.lockCustomerSettlementOrders(
      input.customerId,
      transaction,
      input.salesOrderId,
      input.salesOrderIds,
    );
    const subjectOrders = lockedOrders.filter(
      (order) => Number(order.customerId) === Number(input.customerId),
    );
    const isExcludedFundOrder = (order: SalesOrder) =>
      options.excludeCustomerFundOrders === true && isCustomerFundSalesOrder(order.orderType);
    for (const orderId of input.salesOrderIds || []) {
      const order = lockedOrders.find((candidate) => candidate.id === orderId);
      if (!order) throw createHttpError(404, '销售单不存在');
      if (isRetiredSettlementSalesOrder(order)) {
        throw createHttpError(400, '独立抵账销售已停用，不能继续收退款');
      }
      if (Number(order.customerId) !== Number(input.customerId)) {
        throw createHttpError(400, '销售单不属于该客户');
      }
      if (isExcludedFundOrder(order)) {
        throw createHttpError(400, '机动费金融子单不能通过普通收款处理');
      }
      if (!['in_progress', 'completed', 'partially_returned'].includes(order.status)) {
        throw createHttpError(400, '只能对进行中、已完成或部分退货的销售单收款');
      }
    }
    if (input.salesOrderId) {
      const order = lockedOrders.find((candidate) => candidate.id === input.salesOrderId);
      if (!order) throw createHttpError(404, '销售单不存在');
      if (isRetiredSettlementSalesOrder(order)) {
        throw createHttpError(400, '独立抵账销售已停用，不能继续收退款');
      }
      if (Number(order.customerId) !== Number(input.customerId)) {
        throw createHttpError(400, '销售单不属于该客户');
      }
      if (isExcludedFundOrder(order)) {
        throw createHttpError(400, '机动费金融子单不能通过普通收款处理');
      }
      if (order.status === 'cancelled' || order.status === 'fully_returned') {
        throw createHttpError(400, '已取消或全部退货的订单不能收款');
      }
      if (!['in_progress', 'completed', 'partially_returned'].includes(order.status)) {
        throw createHttpError(400, '只能对进行中、已完成或部分退货的销售单收款');
      }

      const settlement = await this.reconcileCustomerOrders(
        subjectOrders,
        input.customerId,
        transaction,
      );
      const pendingAmount = calcPendingAmount(
        calcOrderEffectiveAmount(order.totalAmount, order.returnedAmount),
        settlement.get(order.id)?.settledAmount ?? 0,
      );
      if (input.amount > pendingAmount) {
        throw createHttpError(400, `收款金额不能超过应收金额 ¥${pendingAmount.toFixed(2)}`);
      }

      return [{ order, amount: Number(input.amount) }];
    }

    const pendingOrders = sortOrdersByCreatedAtThenId(
      lockedOrders.filter(
        (order) =>
          (!input.salesOrderIds?.length || input.salesOrderIds.includes(order.id)) &&
          Number(order.customerId) === Number(input.customerId) &&
          !isRetiredSettlementSalesOrder(order) &&
          !isExcludedFundOrder(order) &&
          ['in_progress', 'completed', 'partially_returned'].includes(order.status),
      ),
    );

    const settlement = await this.reconcileCustomerOrders(
      subjectOrders,
      input.customerId,
      transaction,
    );

    const allocation = allocatePaymentToOrders({
      amount: input.amount,
      orders: pendingOrders.map((order) => ({
        id: order.id,
        effectiveAmount: calcOrderEffectiveAmount(order.totalAmount, order.returnedAmount),
        settledAmount: settlement.get(order.id)?.settledAmount ?? 0,
      })),
    });
    if (allocation.unallocatedAmount > 0 && input.salesOrderIds === undefined) {
      const pendingTotal = sumMoney(
        pendingOrders.map((order) =>
          calcPendingAmount(
            calcOrderEffectiveAmount(order.totalAmount, order.returnedAmount),
            settlement.get(order.id)?.settledAmount ?? 0,
          ),
        ),
      );
      throw createHttpError(400, `收款金额不能超过待收合计 ¥${pendingTotal.toFixed(2)}`);
    }

    const allocatedOrders: CustomerOrderAllocation[] = [];
    for (const allocated of allocation.allocations) {
      const order = pendingOrders.find((candidate) => candidate.id === allocated.orderId);
      if (!order) continue;
      allocatedOrders.push({ order, amount: allocated.amount });
    }

    return allocatedOrders;
  }

  private async prepareSupplierPayment(
    input: SupplierPaymentInput,
    transaction: Transaction,
  ): Promise<SupplierOrderAllocation[]> {
    const lockedOrders = await this.lockSupplierSettlementOrders(
      input.supplierId,
      transaction,
      input.purchaseOrderId,
      input.purchaseOrderIds,
    );
    for (const orderId of input.purchaseOrderIds || []) {
      const order = lockedOrders.find((candidate) => candidate.id === orderId);
      if (!order) throw createHttpError(404, '采购单不存在');
      if (getPurchaseOrderSupplierBaseAmount(order, input.supplierId) <= 0) {
        throw createHttpError(400, '该采购单不属于当前供应商或没有可付款金额');
      }
      if (!['completed', 'partially_returned'].includes(order.status)) {
        throw createHttpError(400, '只能对已完成或部分退货的采购单付款');
      }
    }
    if (input.purchaseOrderId) {
      const order = lockedOrders.find((candidate) => candidate.id === input.purchaseOrderId);
      if (!order) throw createHttpError(404, '采购单不存在');
      const orderForRecognition = order;

      if (order.status === 'cancelled') {
        throw createHttpError(400, '已取消或全部退货的订单不能付款');
      }
      if (!['completed', 'partially_returned'].includes(order.status)) {
        throw createHttpError(400, '只能对已完成或部分退货的采购单付款');
      }

      const supplierTotal = getPurchaseOrderSupplierBaseAmount(
        orderForRecognition,
        Number(input.supplierId),
      );
      const settlement = await this.reconcileSupplierOrders(
        lockedOrders,
        input.supplierId,
        transaction,
      );
      const supplierPaid = settlement.get(order.id)?.settledAmount ?? 0;
      const supplierReturnedAmount = getPurchaseOrderSupplierReturnedAmount(
        orderForRecognition,
        Number(input.supplierId),
      );
      const supplierPending = calcBalanceAfterReturn(
        calcPendingAmount(supplierTotal, supplierPaid),
        supplierReturnedAmount,
      );
      if (supplierTotal <= 0 && supplierPending <= 0) {
        throw createHttpError(400, '该采购单不属于当前供应商或没有可付款金额');
      }
      if (input.amount > supplierPending) {
        throw createHttpError(
          400,
          `付款金额不能超过该供应商应付金额 ¥${supplierPending.toFixed(2)}`,
        );
      }

      const globalPending = calcBalanceAfterReturn(
        calcPendingAmount(order.totalAmount, order.paidAmount),
        order.returnedAmount,
      );
      if (input.amount > globalPending) {
        throw createHttpError(400, `付款金额不能超过采购单总应付金额 ¥${globalPending.toFixed(2)}`);
      }

      return [{ order, amount: Number(input.amount) }];
    }

    const pendingOrders = sortOrdersByCreatedAtThenId(
      lockedOrders.filter(
        (order) =>
          (!input.purchaseOrderIds?.length || input.purchaseOrderIds.includes(order.id)) &&
          getPurchaseOrderSupplierBaseAmount(order, input.supplierId) > 0 &&
          ['completed', 'partially_returned'].includes(order.status),
      ),
    );

    const settlement = await this.reconcileSupplierOrders(
      lockedOrders,
      input.supplierId,
      transaction,
    );

    const allocation = allocatePaymentToOrders({
      amount: input.amount,
      orders: pendingOrders.map((order) => ({
        id: order.id,
        effectiveAmount: calcOrderEffectiveAmount(
          getPurchaseOrderSupplierBaseAmount(order, input.supplierId),
          getPurchaseOrderSupplierReturnedAmount(order, input.supplierId),
        ),
        settledAmount: settlement.get(order.id)?.settledAmount ?? 0,
      })),
    });
    if (allocation.unallocatedAmount > 0 && input.purchaseOrderIds === undefined) {
      const pendingTotal = sumMoney(
        pendingOrders.map((order) =>
          calcPendingAmount(
            calcOrderEffectiveAmount(
              getPurchaseOrderSupplierBaseAmount(order, input.supplierId),
              getPurchaseOrderSupplierReturnedAmount(order, input.supplierId),
            ),
            settlement.get(order.id)?.settledAmount ?? 0,
          ),
        ),
      );
      throw createHttpError(400, `付款金额不能超过待付合计 ¥${pendingTotal.toFixed(2)}`);
    }

    const allocatedOrders: SupplierOrderAllocation[] = [];
    for (const allocated of allocation.allocations) {
      const order = pendingOrders.find((candidate) => candidate.id === allocated.orderId);
      if (!order) continue;
      allocatedOrders.push({ order, amount: allocated.amount });
    }

    return allocatedOrders;
  }

  private async reconcileCustomerOrders(
    orders: SalesOrder[],
    customerId: number,
    transaction: Transaction,
  ): Promise<Map<number, LegacySettlementOrderResult>> {
    const logs = await FinanceLog.findAll({
      where: { targetType: 'customer', targetId: customerId },
      transaction,
      order: [['id', 'ASC']],
      lock: transaction.LOCK.UPDATE,
    });
    const result = reconcileLegacySettlement({
      kind: 'customer',
      orders: orders.map((order) => ({
        id: order.id,
        orderNo: order.orderNo,
        projectedAmount: order.receivedAmount,
        createdAt: order.createdAt,
      })),
      logs,
    });
    if (result.state === 'frozen') {
      throw createHttpError(409, `历史结算数据无法安全归集：${result.anomalies.join('；')}`);
    }
    return new Map(result.orders.map((order) => [order.orderId, order]));
  }

  private async reconcileSupplierOrders(
    orders: PurchaseOrder[],
    supplierId: number,
    transaction: Transaction,
  ): Promise<Map<number, LegacySettlementOrderResult>> {
    const orderIds = new Set(orders.map((order) => Number(order.id)));
    const logs = await FinanceLog.findAll({
      where: {
        [Op.or]: [
          { targetType: 'supplier', targetId: supplierId },
          {
            targetType: 'supplier',
            refType: { [Op.in]: ['purchase_order', 'purchase_refund'] },
            refId: { [Op.in]: [...orderIds] },
          },
        ],
      },
      transaction,
      order: [['id', 'ASC']],
      lock: transaction.LOCK.UPDATE,
    });
    const targetLogs = logs.filter((log) => Number(log.targetId) === Number(supplierId));
    const getBoundNetForOrder = (orderId: number, targetId?: number): number =>
      sumMoney(
        logs
          .filter(
            (log) =>
              Number(log.refId) === Number(orderId) &&
              (targetId === undefined || Number(log.targetId) === Number(targetId)),
          )
          .map((log) => {
            if (log.type === 'pay' && log.refType === 'purchase_order') return log.amount;
            if (log.type === 'receive' && log.refType === 'purchase_refund') {
              return -Number(log.amount);
            }
            return 0;
          }),
      );
    const result = reconcileLegacySettlement({
      kind: 'supplier',
      orders: orders.map((order) => {
        const supplierIds = new Set<number>([
          Number(order.supplierId),
          ...((order as PurchaseOrder & { items?: PurchaseItem[] }).items ?? []).map((item) =>
            Number(item.supplierId ?? order.supplierId),
          ),
        ]);
        const targetBound = getBoundNetForOrder(order.id, supplierId);
        let projectedAmount = Number(order.paidAmount);
        if (supplierIds.size > 1) {
          projectedAmount =
            Number(order.supplierId) === Number(supplierId)
              ? Math.max(
                  targetBound,
                  sumMoney([order.paidAmount, -getBoundNetForOrder(order.id) + targetBound]),
                )
              : targetBound;
        }
        return {
          id: order.id,
          orderNo: order.orderNo,
          projectedAmount,
          createdAt: order.createdAt,
        };
      }),
      logs: targetLogs,
    });
    if (result.state === 'frozen') {
      throw createHttpError(409, `历史结算数据无法安全归集：${result.anomalies.join('；')}`);
    }
    return new Map(result.orders.map((order) => [order.orderId, order]));
  }
}
