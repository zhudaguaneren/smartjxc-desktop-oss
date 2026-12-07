import {
  assertCanonicalOrderHeaderState,
  isLegacyOrderHeaderState,
} from '../utils/orderHeaderState';
import {
  claimMutationRequest,
  completeMutationRequest,
  readCompletedMutationRequest,
} from './mutationRequestIdempotency';
import { Transaction } from 'sequelize';

import sequelize from '../config/database';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import { assertStandaloneSalesMutation } from '../utils/managedSalesOrder';
import { rollbackTransactionSafely } from './transactionService';
import { Product, PurchaseItem, PurchaseOrder, SalesItem, SalesOrder } from '../models';
import { FinanceService } from './FinanceService';
import { InventoryService } from './InventoryService';
import { logAction } from '../utils/logger';
import {
  lockTransactionResources,
  normalizeTransactionLockIds,
} from '../utils/transactionLockOrder';
import {
  calcDueDate,
  resolveConfirmedSalesOrderStatus,
  assertCanConfirmSalesOrder,
  assertCanReturnSalesOrder,
  resolveReturnedSalesOrderStatus,
} from '../utils/salesOrderState';
import {
  calcRefundDue,
  calcWeightedCostPrice,
  calculateReturnedLineAmount,
  calcPendingAmount,
  minMoney,
  sumMoney,
} from '../utils/financeCalculation';
import { getPurchaseOrderMainSupplierExtraAmount } from '../utils/financeRecognition';
import { groupStockReturns } from '../utils/stockReturnValuation';
import { buildSalesItemOutboundCostUpdate } from './salesOutboundCost';
import { resolveSalesItemReturnCostAmount } from './salesCostLookupService';
import {
  assertNoRetiredPurchaseReferences,
  assertNoRetiredSalesReferences,
} from './purchase/retiredPurchaseReferenceProbe';

type SalesOrderWithItems = SalesOrder & { items?: SalesItem[] };
type PurchaseOrderWithItems = PurchaseOrder & { items?: PurchaseItem[] };

export type OrderFulfillmentActor = {
  userId?: number;
  username?: string;
  ip?: string;
};

export type ReturnItemInput = {
  itemId?: number;
  productId: number;
  quantity: number;
  reason?: string;
};

type SalesReturnInput = {
  idempotencyKey?: unknown;
  actor: OrderFulfillmentActor;
  items?: ReturnItemInput[];
  remark?: string;
};

type PurchaseReturnInput = {
  idempotencyKey?: unknown;
  actor: OrderFulfillmentActor;
  items?: ReturnItemInput[];
  remark?: string;
};

export type SalesOutboundResult = {
  orderId: number;
  orderNo: string;
  splitDelivery: boolean;
};

export type PurchaseInboundResult = {
  orderId: number;
  orderNo: string;
  autoDeliveredOrders: string[];
  autoPromotedOrders: string[];
};

export type SalesReturnResult = {
  replayed?: true;
  orderId: number;
  orderNo: string;
  returnAmount: number;
  isFullReturn: boolean;
  refundAmount: number;
  refundableAmount: number;
};

export type PurchaseReturnResult = {
  replayed?: true;
  orderId: number;
  orderNo: string;
  returnAmount: number;
  isFullReturn: boolean;
  refundAmount: number;
  refundableAmount: number;
};

const createHttpError = (status: number, message: string): Error & { status?: number } => {
  const error = new Error(message) as Error & { status?: number };
  error.status = status;
  return error;
};

const getSalesOrderItems = (order: SalesOrderWithItems | null | undefined): SalesItem[] =>
  Array.isArray(order?.items) ? order.items : [];

type ReturnableOrderItem = SalesItem | PurchaseItem;

type PreparedReturnItem<Item extends ReturnableOrderItem> = {
  orderItem: Item;
  returnItem: Required<Pick<ReturnItemInput, 'itemId' | 'productId' | 'quantity'>> &
    Pick<ReturnItemInput, 'reason'>;
};

const assertLockedOrderItems = <Item extends ReturnableOrderItem>(
  candidates: Item[],
  lockedItems: Item[],
  orderId: number,
  orderLabel: string,
): Item[] => {
  const candidateIds = normalizeTransactionLockIds(candidates.map((item) => item.id));
  const currentItems = lockedItems
    .filter((item) => item.orderId === orderId)
    .sort((left, right) => left.id - right.id);
  const currentIds = normalizeTransactionLockIds(currentItems.map((item) => item.id));

  if (
    candidateIds.length !== candidates.length ||
    currentIds.length !== lockedItems.length ||
    JSON.stringify(candidateIds) !== JSON.stringify(currentIds)
  ) {
    throw createHttpError(409, `${orderLabel}明细已变化，请重试`);
  }

  return currentItems;
};

const assertPositiveSafeInteger = (value: unknown, message: string): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw createHttpError(400, message);
  }
  return value;
};

const prepareReturnItems = <Item extends ReturnableOrderItem>(
  orderItems: Item[],
  rawItems: unknown,
  orderLabel: string,
): PreparedReturnItem<Item>[] => {
  if (rawItems === undefined) {
    const remainingItems = orderItems
      .map((orderItem) => ({
        orderItem,
        returnItem: {
          itemId: orderItem.id,
          productId: orderItem.productId,
          quantity: Number(orderItem.quantity) - Number(orderItem.returnedQty || 0),
        },
      }))
      .filter(({ returnItem }) => returnItem.quantity > 0);

    if (remainingItems.length === 0) {
      throw createHttpError(400, `${orderLabel}没有剩余可退商品`);
    }

    for (const { returnItem } of remainingItems) {
      assertPositiveSafeInteger(returnItem.quantity, '退货数量必须大于0且为整数');
    }
    return remainingItems;
  }

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw createHttpError(400, '退货明细必须是非空数组');
  }

  const itemsById = new Map(orderItems.map((item) => [item.id, item]));
  const itemsByProductId = new Map<number, Item[]>();
  for (const item of orderItems) {
    const productItems = itemsByProductId.get(item.productId) || [];
    productItems.push(item);
    itemsByProductId.set(item.productId, productItems);
  }

  const resolvedItemIds = new Set<number>();
  return rawItems.map((rawItem: unknown) => {
    if (!rawItem || typeof rawItem !== 'object') {
      throw createHttpError(400, '退货明细格式无效');
    }

    const itemInput = rawItem as Partial<ReturnItemInput>;
    const productId = assertPositiveSafeInteger(itemInput.productId, '商品ID必须是正整数');
    const quantity = assertPositiveSafeInteger(itemInput.quantity, '退货数量必须大于0且为整数');

    let orderItem: Item | undefined;
    if (itemInput.itemId !== undefined) {
      const itemId = assertPositiveSafeInteger(itemInput.itemId, '退货明细ID必须是正整数');
      orderItem = itemsById.get(itemId);
      if (!orderItem) {
        throw createHttpError(400, `明细ID ${itemId} 不属于该${orderLabel}`);
      }
      if (orderItem.productId !== productId) {
        throw createHttpError(400, `明细ID ${itemId} 与商品ID ${productId} 不匹配`);
      }
    } else {
      const productItems = itemsByProductId.get(productId) || [];
      if (productItems.length === 0) {
        throw createHttpError(400, `商品ID ${productId} 不在${orderLabel}中`);
      }
      if (productItems.length > 1) {
        throw createHttpError(409, `商品ID ${productId} 在${orderLabel}中有多条明细，请提供itemId`);
      }
      [orderItem] = productItems;
    }

    if (resolvedItemIds.has(orderItem.id)) {
      throw createHttpError(400, `退货明细ID ${orderItem.id} 重复`);
    }
    resolvedItemIds.add(orderItem.id);

    const remainingQty = Number(orderItem.quantity) - Number(orderItem.returnedQty || 0);
    if (quantity > remainingQty) {
      throw createHttpError(
        400,
        `商品"${orderItem.snapshot_product_name || '未知'}"退货数量(${quantity})不能超过剩余可退数量(${remainingQty})`,
      );
    }

    return {
      orderItem,
      returnItem: {
        itemId: orderItem.id,
        productId: orderItem.productId,
        quantity,
        reason: itemInput.reason,
      },
    };
  });
};

const toOperatorId = (actor: OrderFulfillmentActor): number => actor.userId || 0;

export class OrderFulfillmentService {
  private inventoryService: InventoryService;
  private financeService: FinanceService;

  constructor(
    input: { inventoryService?: InventoryService; financeService?: FinanceService } = {},
  ) {
    this.inventoryService = input.inventoryService ?? new InventoryService();
    this.financeService = input.financeService ?? new FinanceService();
  }

  async confirmSalesOutbound(
    orderId: number,
    actor: OrderFulfillmentActor,
    expectedOrderNo?: string,
  ): Promise<SalesOutboundResult> {
    const transaction = await sequelize.transaction();

    try {
      const { salesOrders } = await lockTransactionResources(
        { salesOrderIds: [orderId] },
        transaction,
      );
      const order = salesOrders[0] as SalesOrderWithItems | undefined;

      if (!order) {
        throw createHttpError(404, '销售单不存在');
      }
      // 恢复可能重用主键，使用头锁下的单号核对调用方确认的单据。
      if (
        expectedOrderNo !== undefined &&
        (order.id !== orderId || order.orderNo !== expectedOrderNo)
      ) {
        throw createHttpError(409, '销售单标识已变化，请刷新后重试');
      }

      assertStandaloneSalesMutation(order, '确认出库');
      try {
        assertCanConfirmSalesOrder(order.status);
      } catch {
        throw createHttpError(400, '该订单状态无法确认出库');
      }

      const itemCandidates = await SalesItem.findAll({
        where: { orderId: order.id },
        transaction,
        order: [['id', 'ASC']],
      });
      const lockedResources = await lockTransactionResources(
        {
          salesItemIds: itemCandidates.map((item) => item.id),
          productIds: itemCandidates.map((item) => item.productId),
          customerIds: [order.customerId],
        },
        transaction,
      );
      const items = lockedResources.salesItems;
      await assertNoRetiredSalesReferences(
        transaction,
        order.id,
        items.map((item) => Number(item.id)),
      );
      const productsById = new Map(
        lockedResources.products.map((product) => [product.id, product]),
      );
      const customer = lockedResources.customers.find(
        (lockedCustomer) => lockedCustomer.id === order.customerId,
      );
      order.items = items;

      if (order.needSplitDelivery) {
        order.status = resolveConfirmedSalesOrderStatus(true);
        order.deliveryStatus = 'pending';
        await order.save({ transaction });

        await logAction(
          actor.userId,
          actor.username,
          '订单管理',
          '确认分批销售',
          `销售单 ${order.orderNo} 已确认，进入待送状态，请根据库存情况创建送货单`,
          actor.ip,
          order.id.toString(),
          'success',
          transaction,
        );

        await transaction.commit();
        return {
          orderId: order.id,
          orderNo: order.orderNo,
          splitDelivery: true,
        };
      }

      // 同一商品可能分多行。写出库前，用锁内库存校验该商品的累计需求。
      const requiredByProductId = new Map<number, number>();
      for (const { productId, quantity } of items) {
        requiredByProductId.set(productId, (requiredByProductId.get(productId) ?? 0) + quantity);
      }
      for (const [productId, required] of requiredByProductId) {
        const product = productsById.get(productId);
        if (!product) {
          continue;
        }
        if (product.stockQty < required) {
          throw createHttpError(
            400,
            `以下商品库存不足，请先完成采购入库：\n"${product.name}" (当前库存: ${product.stockQty}, 需要: ${required})`,
          );
        }
      }

      for (const item of items) {
        const product = productsById.get(item.productId);
        if (!product) {
          continue;
        }

        Object.assign(
          item,
          buildSalesItemOutboundCostUpdate(item, Number(item.quantity), product.costPrice, 0),
        );
        await item.save({ transaction });

        await this.inventoryService.deductStock(
          item.productId,
          item.quantity,
          'sales',
          order.id,
          toOperatorId(actor),
          transaction,
        );
      }

      order.status = resolveConfirmedSalesOrderStatus(false);

      if (customer) {
        order.dueDate = calcDueDate(new Date(), customer.creditPeriod);
      }

      await order.save({ transaction });

      if (customer) {
        await this.financeService.recordReceivable(
          order.customerId,
          Number(order.totalAmount),
          order.id,
          toOperatorId(actor),
          transaction,
        );
      }

      await logAction(
        actor.userId,
        actor.username,
        '订单管理',
        '确认出库',
        `销售单 ${order.orderNo} 确认出库`,
        actor.ip,
        order.id.toString(),
        'success',
        transaction,
      );

      await transaction.commit();
      return {
        orderId: order.id,
        orderNo: order.orderNo,
        splitDelivery: false,
      };
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }

  async returnSalesOrder(orderId: number, input: SalesReturnInput): Promise<SalesReturnResult> {
    const identity = {
      action: 'sales_return' as const,
      targetId: orderId,
      operatorId: input.actor.userId,
      idempotencyKey: input.idempotencyKey,
      payload: { items: input.items, remark: input.remark },
    };
    // WAL 允许已完成回执在其他事务持有文件写锁时直接回放。
    if (input.idempotencyKey !== undefined && getBoundStandaloneSqliteSequelize() === sequelize) {
      const completed = await sequelize.transaction({ readOnly: true }, (snapshot) =>
        readCompletedMutationRequest<SalesReturnResult>(identity, snapshot),
      );
      if (completed.replay) return { ...completed.replay, replayed: true };
    }
    const transaction = await sequelize.transaction();

    try {
      // 排队期间可能有同键事务提交；在锁下重读以保持原冲突优先级。
      const completed = await readCompletedMutationRequest<SalesReturnResult>(
        identity,
        transaction,
      );
      if (completed.replay) {
        await transaction.commit();
        return { ...completed.replay, replayed: true };
      }
      if (input.idempotencyKey !== undefined) {
        const oldHeader = await SalesOrder.findByPk(orderId, {
          attributes: ['id', 'status'],
          transaction,
        });
        if (oldHeader) assertCanonicalOrderHeaderState('sales', oldHeader.status);
        // 新有键请求只非锁定探测历史引用，不提前判普通头或退货业务；后续仍须原头/明细锁后复核。
        const candidateItems = await SalesItem.findAll({
          where: { orderId },
          attributes: ['id'],
          transaction,
          order: [['id', 'ASC']],
        });
        await assertNoRetiredSalesReferences(
          transaction,
          orderId,
          candidateItems.map((item) => Number(item.id)),
        );
      }
      // 唯一键请求锁仍先于任何业务行锁；并发首请求尚未提交时由原claim负责串行化和再校验。
      const idempotency = await claimMutationRequest<SalesReturnResult>(identity, transaction);
      if (idempotency.replay) {
        await transaction.commit();
        return { ...idempotency.replay, replayed: true };
      }
      const headerLocks = await lockTransactionResources({ salesOrderIds: [orderId] }, transaction);
      const order = headerLocks.salesOrders[0] as SalesOrderWithItems | undefined;

      if (!order) {
        throw createHttpError(404, '销售单不存在');
      }

      assertStandaloneSalesMutation(order, '退货', true);

      try {
        assertCanReturnSalesOrder(order.status, Boolean(order.needSplitDelivery));
      } catch {
        const message =
          order.needSplitDelivery && order.status === 'in_progress'
            ? '进行中的分批送货销售单不能退货，请在全部送达后再操作'
            : '只有已出库、进行中或部分退货的销售单可以退货';
        throw createHttpError(400, message);
      }

      const itemCandidates = await SalesItem.findAll({
        where: { orderId: order.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      });
      const detailLocks = await lockTransactionResources(
        { salesItemIds: itemCandidates.map((item) => item.id) },
        transaction,
      );
      const orderItems = assertLockedOrderItems(
        itemCandidates,
        detailLocks.salesItems,
        order.id,
        '销售单',
      );

      await assertNoRetiredSalesReferences(
        transaction,
        order.id,
        orderItems.map((item) => Number(item.id)),
      );

      const preparedReturnItems = prepareReturnItems(orderItems, input.items, '销售单');
      await lockTransactionResources(
        {
          productIds: preparedReturnItems.map(({ orderItem }) => orderItem.productId),
          customerIds: [order.customerId],
        },
        transaction,
      );

      const needSplitDelivery = Boolean(order.needSplitDelivery);
      const noLiveLinkedCosts = new Map<string, number>();
      const stockReturns = groupStockReturns(
        preparedReturnItems.map(({ orderItem, returnItem }) => {
          const costAmount = resolveSalesItemReturnCostAmount(
            order.id,
            orderItem,
            noLiveLinkedCosts,
            returnItem.quantity,
            needSplitDelivery,
          );
          if (costAmount === null) {
            throw createHttpError(
              409,
              `销售明细 ${orderItem.id} 缺少可确认的原出库成本，请核实已保存的成本证据后再退货`,
            );
          }
          return { productId: orderItem.productId, quantity: returnItem.quantity, costAmount };
        }),
      );

      const returnAmount = minMoney(
        sumMoney(
          preparedReturnItems.map(({ orderItem, returnItem }) =>
            calcPendingAmount(
              calculateReturnedLineAmount(
                orderItem,
                sumMoney([orderItem.returnedQty, returnItem.quantity]),
              ),
              calculateReturnedLineAmount(orderItem, orderItem.returnedQty),
            ),
          ),
        ),
        Math.max(0, calcPendingAmount(order.totalAmount, order.returnedAmount)),
      );

      for (const { orderItem, returnItem } of preparedReturnItems) {
        orderItem.returnedQty = Number(orderItem.returnedQty || 0) + returnItem.quantity;
        await orderItem.save({ transaction });
      }
      for (const stockReturn of stockReturns) {
        await this.inventoryService.addStock(
          stockReturn.productId,
          stockReturn.quantity,
          'sales_return',
          order.id,
          toOperatorId(input.actor),
          transaction,
          'sales_return',
          input.remark || `销售退货 - ${order.orderNo}`,
          { totalAmount: stockReturn.totalAmount },
        );
      }

      const totalQuantity = sumMoney(orderItems.map((item) => item.quantity));
      const returnedQuantity = sumMoney(orderItems.map((item) => item.returnedQty || 0));
      const isFullReturn = returnedQuantity >= totalQuantity;

      order.status = resolveReturnedSalesOrderStatus(totalQuantity, returnedQuantity);
      order.returnedAmount = sumMoney([order.returnedAmount, returnAmount]);
      await order.save({ transaction });

      const refundAmount = calcRefundDue({
        receivedAmount: order.receivedAmount,
        totalAmount: order.totalAmount,
        returnedAmount: order.returnedAmount,
      });

      if (returnAmount > 0) {
        await this.financeService.recordReceivable(
          order.customerId,
          returnAmount,
          order.id,
          toOperatorId(input.actor),
          transaction,
          true,
        );
      }

      await logAction(
        input.actor.userId,
        input.actor.username,
        '订单管理',
        '销售退货',
        `销售单 ${order.orderNo} 退货，退货金额: ¥${returnAmount.toFixed(2)}，状态: ${isFullReturn ? '全部退货' : '部分退货'}`,
        input.actor.ip,
        order.id.toString(),
        'success',
        transaction,
      );

      const result: SalesReturnResult = {
        orderId: order.id,
        orderNo: order.orderNo,
        returnAmount,
        isFullReturn,
        refundAmount,
        refundableAmount: refundAmount,
      };
      await completeMutationRequest(idempotency.request, result, transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }

  async confirmPurchaseInbound(
    orderId: number,
    actor: OrderFulfillmentActor,
    expectedOrderNo?: string,
  ): Promise<PurchaseInboundResult> {
    const transaction = await sequelize.transaction();

    try {
      const headerLocks = await lockTransactionResources(
        {
          purchaseOrderIds: [orderId],
        },
        transaction,
      );
      const order = headerLocks.purchaseOrders[0] as PurchaseOrderWithItems | undefined;

      if (!order) {
        throw createHttpError(404, '采购单不存在');
      }
      // 完整恢复可能重用主键，以头锁下的实际单号核对调用方看到的单据。
      if (
        expectedOrderNo !== undefined &&
        (order.id !== orderId || order.orderNo !== expectedOrderNo)
      ) {
        throw createHttpError(409, '采购单标识已变化，请刷新后重试');
      }

      const legacyHeaderState = isLegacyOrderHeaderState('purchase', order.status);
      if (!legacyHeaderState) assertCanonicalOrderHeaderState('purchase', order.status);
      if (order.status !== 'draft' && !legacyHeaderState) {
        throw createHttpError(400, '该订单状态无法确认入库');
      }

      const purchaseItemCandidates = await PurchaseItem.findAll({
        where: { orderId: order.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      });
      const detailLocks = await lockTransactionResources(
        { purchaseItemIds: purchaseItemCandidates.map((item) => item.id) },
        transaction,
      );

      // 旧写入口已退出；真实旧表和已完整登记的物理退役都由同事务准入探针处理。
      await assertNoRetiredPurchaseReferences(
        transaction,
        order.id,
        purchaseItemCandidates.map((item) => item.id),
      );
      assertCanonicalOrderHeaderState('purchase', order.status);

      const items = detailLocks.purchaseItems;
      order.items = items;
      if (items.some((item) => Number(item.price) <= 0)) {
        throw createHttpError(400, '存在价格为0的商品，无法通过审核');
      }

      const tailLocks = await lockTransactionResources(
        {
          productIds: items.map((item) => item.productId),
          supplierIds: [
            order.supplierId,
            ...items.map((item) => item.supplierId || order.supplierId),
          ],
        },
        transaction,
      );
      const productsById = new Map(tailLocks.products.map((product) => [product.id, product]));

      const supplierAmounts = new Map<number, number>();
      for (const item of items) {
        await this.receivePurchaseItemStock(
          order,
          item,
          productsById.get(item.productId),
          transaction,
          actor,
        );
        const itemSupplierId = item.supplierId || order.supplierId;
        supplierAmounts.set(
          itemSupplierId,
          sumMoney([supplierAmounts.get(itemSupplierId) || 0, item.amount]),
        );
      }

      const mainSupplierExtraAmount = getPurchaseOrderMainSupplierExtraAmount(order);
      if (mainSupplierExtraAmount > 0 && order.supplierId) {
        supplierAmounts.set(
          order.supplierId,
          sumMoney([supplierAmounts.get(order.supplierId) || 0, mainSupplierExtraAmount]),
        );
      }

      order.status = 'completed';
      await order.save({ transaction });

      for (const [supplierId, amount] of supplierAmounts) {
        if (amount > 0) {
          await this.financeService.recordPayable(
            supplierId,
            amount,
            order.id,
            toOperatorId(actor),
            transaction,
            false,
            `采购入库 - ${order.orderNo}`,
            'purchase_order',
          );
        }
      }

      // 历史关联已在首写前拒绝；这两个字段仅保留确认响应兼容，不参与占用或到货计算。
      const autoDeliveredOrders: string[] = [];
      const autoPromotedOrders: string[] = [];

      await logAction(
        actor.userId,
        actor.username,
        '订单管理',
        '确认入库',
        `采购单 ${order.orderNo} 确认入库`,
        actor.ip,
        order.id.toString(),
        'success',
        transaction,
      );

      await transaction.commit();
      return {
        orderId: order.id,
        orderNo: order.orderNo,
        autoDeliveredOrders,
        autoPromotedOrders,
      };
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }

  async returnPurchaseOrder(
    orderId: number,
    input: PurchaseReturnInput,
  ): Promise<PurchaseReturnResult> {
    const identity = {
      action: 'purchase_return' as const,
      targetId: orderId,
      operatorId: input.actor.userId,
      idempotencyKey: input.idempotencyKey,
      payload: { items: input.items, remark: input.remark },
    };
    if (input.idempotencyKey !== undefined && getBoundStandaloneSqliteSequelize() === sequelize) {
      const completed = await sequelize.transaction({ readOnly: true }, (snapshot) =>
        readCompletedMutationRequest<PurchaseReturnResult>(identity, snapshot),
      );
      if (completed.replay) return { ...completed.replay, replayed: true };
    }
    const transaction = await sequelize.transaction();

    try {
      const completed = await readCompletedMutationRequest<PurchaseReturnResult>(
        identity,
        transaction,
      );
      if (completed.replay) {
        await transaction.commit();
        return { ...completed.replay, replayed: true };
      }
      if (input.idempotencyKey !== undefined) {
        const oldHeader = await PurchaseOrder.findByPk(orderId, {
          attributes: ['id', 'status'],
          transaction,
        });
        if (oldHeader) assertCanonicalOrderHeaderState('purchase', oldHeader.status);
      }
      const idempotency = await claimMutationRequest<PurchaseReturnResult>(identity, transaction);
      if (idempotency.replay) {
        await transaction.commit();
        return { ...idempotency.replay, replayed: true };
      }
      const headerLocks = await lockTransactionResources(
        { purchaseOrderIds: [orderId] },
        transaction,
      );
      const order = headerLocks.purchaseOrders[0] as PurchaseOrderWithItems | undefined;

      if (!order) {
        throw createHttpError(404, '采购单不存在');
      }

      assertCanonicalOrderHeaderState('purchase', order.status);
      if (!['completed', 'partially_returned'].includes(order.status)) {
        throw createHttpError(400, '只有已完成或部分退货的采购单可以退货');
      }

      const itemCandidates = await PurchaseItem.findAll({
        where: { orderId: order.id },
        transaction,
        order: [['id', 'ASC']],
      });
      const detailLocks = await lockTransactionResources(
        { purchaseItemIds: itemCandidates.map((item) => item.id) },
        transaction,
      );
      const orderItems = assertLockedOrderItems(
        itemCandidates,
        detailLocks.purchaseItems,
        order.id,
        '采购单',
      );
      order.items = orderItems;

      const preparedReturnItems = prepareReturnItems(orderItems, input.items, '采购单');
      const tailLocks = await lockTransactionResources(
        {
          productIds: preparedReturnItems.map(({ orderItem }) => orderItem.productId),
          supplierIds: preparedReturnItems.map(
            ({ orderItem }) => orderItem.supplierId || order.supplierId,
          ),
        },
        transaction,
      );

      const productsById = new Map(tailLocks.products.map((product) => [product.id, product]));
      const returnQuantityByProductId = new Map<number, number>();
      for (const { orderItem, returnItem } of preparedReturnItems) {
        returnQuantityByProductId.set(
          orderItem.productId,
          (returnQuantityByProductId.get(orderItem.productId) || 0) + returnItem.quantity,
        );
      }
      for (const [productId, quantity] of returnQuantityByProductId) {
        const product = productsById.get(productId);
        if (!product) {
          throw createHttpError(400, `商品ID ${productId} 不存在，无法完成采购退货`);
        }
        if (Number(product.stockQty) < quantity) {
          throw createHttpError(
            400,
            `商品"${product.name || productId}"库存不足，当前库存(${product.stockQty})小于退货数量(${quantity})`,
          );
        }
      }

      const supplierReturnAmounts = new Map<number, number>();
      let remainingReturnAmount = Math.max(
        0,
        calcPendingAmount(order.totalAmount, order.returnedAmount),
      );
      for (const { returnItem, orderItem } of preparedReturnItems) {
        const itemReturnAmount = minMoney(
          calcPendingAmount(
            calculateReturnedLineAmount(
              orderItem,
              sumMoney([orderItem.returnedQty, returnItem.quantity]),
            ),
            calculateReturnedLineAmount(orderItem, orderItem.returnedQty),
          ),
          remainingReturnAmount,
        );
        remainingReturnAmount = calcPendingAmount(remainingReturnAmount, itemReturnAmount);
        orderItem.returnedQty = Number(orderItem.returnedQty || 0) + returnItem.quantity;
        await orderItem.save({ transaction });

        await this.inventoryService.returnPurchaseStock(
          orderItem.productId,
          returnItem.quantity,
          order.id,
          toOperatorId(input.actor),
          transaction,
          input.remark || `采购退货 - ${order.orderNo}`,
        );

        const itemSupplierId = orderItem.supplierId || order.supplierId;
        supplierReturnAmounts.set(
          itemSupplierId,
          sumMoney([supplierReturnAmounts.get(itemSupplierId) || 0, itemReturnAmount]),
        );
      }

      const returnAmount = sumMoney([...supplierReturnAmounts.values()]);
      const isFullReturn = orderItems.every((item) => (item.returnedQty || 0) >= item.quantity);
      const hasAnyReturn = orderItems.some((item) => (item.returnedQty || 0) > 0);
      if (isFullReturn) {
        order.status = 'fully_returned';
      } else if (hasAnyReturn) {
        order.status = 'partially_returned';
      }

      order.returnedAmount = sumMoney([order.returnedAmount, returnAmount]);
      const refundableAmount = calcRefundDue({
        receivedAmount: order.paidAmount,
        totalAmount: order.totalAmount,
        returnedAmount: order.returnedAmount,
      });
      await order.save({ transaction });

      for (const [supplierId, amount] of supplierReturnAmounts) {
        if (amount > 0) {
          await this.financeService.recordPayable(
            supplierId,
            amount,
            order.id,
            toOperatorId(input.actor),
            transaction,
            true,
            `采购退货 - ${order.orderNo}`,
            'purchase_return',
          );
        }
      }

      await logAction(
        input.actor.userId,
        input.actor.username,
        '订单管理',
        '采购退货',
        `采购单 ${order.orderNo} 退货，退货金额: ¥${returnAmount.toFixed(2)}，状态: ${isFullReturn ? '全部退货' : '部分退货'}`,
        input.actor.ip,
        order.id.toString(),
        'success',
        transaction,
      );

      const result: PurchaseReturnResult = {
        orderId: order.id,
        orderNo: order.orderNo,
        returnAmount,
        isFullReturn,
        refundAmount: refundableAmount,
        refundableAmount,
      };
      await completeMutationRequest(idempotency.request, result, transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }

  private async receivePurchaseItemStock(
    order: PurchaseOrder,
    item: PurchaseItem,
    product: Product | undefined,
    transaction: Transaction,
    actor: OrderFulfillmentActor,
  ): Promise<void> {
    if (!product) {
      return;
    }

    const beforeQty = product.stockQty;
    const afterQty = beforeQty + item.quantity;
    product.costPrice = calcWeightedCostPrice({
      beforeQty,
      beforeCostPrice: product.costPrice,
      inQty: item.quantity,
      inPrice: item.price,
    });
    await product.save({ transaction });

    await this.inventoryService.addStock(
      item.productId,
      item.quantity,
      'purchase',
      order.id,
      toOperatorId(actor),
      transaction,
      'purchase_in',
    );
    product.stockQty = afterQty;
  }
}
