import { assertNoRetiredSalesReferences } from './purchase/retiredPurchaseReferenceProbe';
import { Op, Transaction } from 'sequelize';
import sequelize from '../config/database';
import { assertStandaloneSalesMutation } from '../utils/managedSalesOrder';
import { SalesOrder, SalesItem, Customer, Product, CustomerAddress } from '../models';
import { logAction } from '../utils/logger';
import { assertCanCancelSalesOrder, assertSalesOrderIsDraft } from '../utils/salesOrderState';
import { rollbackQuoteConversionBySalesOrderId } from './quoteConversionStateService';
import { markSalesCreationRequestDeleted } from './mutationRequestIdempotency';
import { rollbackTransactionSafely } from './transactionService';
import {
  calculateItemsTotal,
  calculateLineTotal,
  normalizeUnitPrice,
} from '../utils/financeCalculation';
import {
  lockTransactionResources,
  normalizeTransactionLockIds,
} from '../utils/transactionLockOrder';

type SalesOrderActor = {
  userId?: number;
  username?: string;
  ip?: string;
};

export type UpdateSalesDraftItemInput = {
  itemId?: number;
  productId: number;
  quantity: number;
  price: number;
  itemRemark?: string;
  deliveryAddressId?: number;
  snapshot_branch_name?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  snapshot_address?: string;
};

export type UpdateSalesDraftInput = {
  customerId: number;
  items: UpdateSalesDraftItemInput[];
  remark?: string;
  snapshot_customer_address?: string;
  needSplitDelivery?: boolean;
};

type LockedSalesStateMutation = {
  transaction: Transaction;
  order: SalesOrder;
  salesItems: SalesItem[];
};

type PreparedSalesDraftItem = {
  orderId: number;
  productId: number;
  quantity: number;
  price: number;
  amount: number;
  item_remark?: string;
  snapshot_product_name?: string;
  snapshot_product_code?: string;
  snapshot_product_spec?: string;
  snapshot_product_unit?: string;
  snapshot_cost_price?: number;
  snapshot_branch_name?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  snapshot_address?: string;
};

type SalesDeliverySnapshot = Pick<
  PreparedSalesDraftItem,
  'snapshot_branch_name' | 'snapshot_contact_person' | 'snapshot_contact_phone' | 'snapshot_address'
>;

const createHttpError = (status: number, message: string): Error & { status?: number } => {
  const error = new Error(message) as Error & { status?: number };
  error.status = status;
  return error;
};

const haveSameIds = (left: readonly unknown[], right: readonly unknown[]): boolean => {
  const normalizedLeft = normalizeTransactionLockIds(left);
  const normalizedRight = normalizeTransactionLockIds(right);
  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((id, index) => id === normalizedRight[index])
  );
};

export class OrderService {
  private async beginLockedSalesStateMutation(
    orderId: number,
    action: '编辑' | '作废' | '删除',
  ): Promise<LockedSalesStateMutation> {
    const transaction = await sequelize.transaction();
    try {
      const headerLocks = await lockTransactionResources({ salesOrderIds: [orderId] }, transaction);
      const order = headerLocks.salesOrders.find((candidate) => candidate.id === orderId);
      if (!order) throw createHttpError(404, '销售单不存在');
      // 退役来源在任何明细或原始SQL前拒绝，保留原独立操作错误合同。
      assertStandaloneSalesMutation(order, action);
      const currentItems = await SalesItem.findAll({
        where: { orderId },
        attributes: ['id'],
        transaction,
        order: [['id', 'ASC']],
      });
      const detailLocks = await lockTransactionResources(
        { salesItemIds: currentItems.map((item) => item.id) },
        transaction,
      );
      const finalItems = await SalesItem.findAll({
        where: { orderId },
        attributes: ['id'],
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      });
      if (
        !haveSameIds(
          currentItems.map((item) => item.id),
          detailLocks.salesItems.map((item) => item.id),
        ) ||
        !haveSameIds(
          detailLocks.salesItems.map((item) => item.id),
          finalItems.map((item) => item.id),
        )
      ) {
        throw createHttpError(409, '销售单明细已变化，请刷新后重试');
      }
      await assertNoRetiredSalesReferences(
        transaction,
        order.id,
        detailLocks.salesItems.map((item) => Number(item.id)),
      );
      return { transaction, order, salesItems: detailLocks.salesItems };
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }

  async updateSalesDraft(
    orderId: number,
    input: UpdateSalesDraftInput,
    actor: SalesOrderActor,
  ): Promise<SalesOrder> {
    if (
      ['linkedPurchaseDraft', 'linkedPurchaseDraftJson', 'updateLinkedPurchaseDraft'].some((key) =>
        Object.prototype.hasOwnProperty.call(input, key),
      )
    ) {
      throw createHttpError(400, '销售单不支持关联采购草稿');
    }
    const locked = await this.beginLockedSalesStateMutation(orderId, '编辑');
    const { transaction, order, salesItems } = locked;

    try {
      assertStandaloneSalesMutation(order, '编辑');
      try {
        assertSalesOrderIsDraft(order.status);
      } catch {
        throw createHttpError(400, '只有草稿状态的销售单可以修改');
      }

      // 显式明细 ID 优先；旧客户端仅在商品能唯一定位时兼容匹配。
      const existingById = new Map(salesItems.map((item) => [item.id, item]));
      const explicitIds = new Set(input.items.map((item) => item.itemId));
      const retainedIds = new Set<number>();
      const existingForInput = input.items.map((item) => {
        const candidates = salesItems.filter((current) => current.productId === item.productId);
        const requestedCount = input.items.filter(
          (current) => current.productId === item.productId,
        ).length;
        let existing: SalesItem | undefined;
        if (item.itemId !== undefined) {
          existing = existingById.get(item.itemId);
          if (!Number.isSafeInteger(item.itemId) || !existing || retainedIds.has(item.itemId)) {
            throw createHttpError(400, '销售明细ID无效、重复或不属于当前订单');
          }
        } else if (candidates.length === 1 && requestedCount === 1) {
          if (!explicitIds.has(candidates[0].id)) existing = candidates[0];
        }
        if (existing) retainedIds.add(existing.id);
        return existing;
      });
      const tailLocks = await lockTransactionResources(
        {
          productIds: input.items.map((item) => item.productId),
          customerIds: [input.customerId],
        },
        transaction,
      );
      const customer = tailLocks.customers.find((candidate) => candidate.id === input.customerId);
      if (!customer) {
        throw createHttpError(400, '客户不存在');
      }
      const productById = new Map(tailLocks.products.map((product) => [product.id, product]));

      const preparedItems: PreparedSalesDraftItem[] = [];
      for (const item of input.items) {
        const product = productById.get(item.productId);
        if (!product) {
          throw createHttpError(400, `商品ID ${item.productId} 不存在`);
        }

        let deliverySnapshot: SalesDeliverySnapshot = {};
        if (item.deliveryAddressId) {
          const address = await CustomerAddress.findByPk(item.deliveryAddressId, { transaction });
          if (address) {
            deliverySnapshot = {
              snapshot_branch_name: address.branchName,
              snapshot_contact_person: address.contactPerson,
              snapshot_contact_phone: address.contactPhone,
              snapshot_address: address.address,
            };
          }
        } else if (item.snapshot_address) {
          deliverySnapshot = {
            snapshot_branch_name: item.snapshot_branch_name,
            snapshot_contact_person: item.snapshot_contact_person,
            snapshot_contact_phone: item.snapshot_contact_phone,
            snapshot_address: item.snapshot_address,
          };
        }

        preparedItems.push({
          orderId: order.id,
          productId: item.productId,
          quantity: item.quantity,
          price: normalizeUnitPrice(item.price),
          amount: calculateLineTotal(item.price, item.quantity),
          item_remark: item.itemRemark || '',
          snapshot_product_name: product.name,
          snapshot_product_code: product.code,
          snapshot_product_spec: product.spec,
          snapshot_product_unit: product.unit,
          snapshot_cost_price: product.costPrice,
          ...deliverySnapshot,
        });
      }

      order.customerId = input.customerId;
      order.totalAmount = calculateItemsTotal(input.items);
      order.remark = input.remark;
      order.snapshot_customer_name = customer.name;
      order.snapshot_customer_contact = customer.contact;
      order.snapshot_customer_phone = customer.phone;
      order.snapshot_customer_address = input.snapshot_customer_address || customer.address;
      if (input.needSplitDelivery !== undefined) {
        order.needSplitDelivery = input.needSplitDelivery;
      }
      await order.save({ transaction });

      const removedIds = salesItems
        .filter((item) => !retainedIds.has(item.id))
        .map((item) => item.id);
      if (removedIds.length > 0) {
        await SalesItem.destroy({
          where: { orderId: order.id, id: { [Op.in]: removedIds } },
          transaction,
        });
      }
      for (const [index, preparedItem] of preparedItems.entries()) {
        const existing = existingForInput[index];
        if (existing) {
          await existing.update(preparedItem, { transaction });
        } else {
          await SalesItem.create(preparedItem, { transaction });
        }
      }

      await logAction(
        actor.userId,
        actor.username,
        '订单管理',
        '修改销售单',
        `修改销售单 ${order.orderNo}`,
        actor.ip,
        order.id.toString(),
        'success',
        transaction,
      );
      await transaction.commit();
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }

    const updatedOrder = await SalesOrder.findByPk(order.id, {
      include: [
        { model: Customer, as: 'customer' },
        { model: SalesItem, as: 'items', include: [{ model: Product, as: 'product' }] },
      ],
    });
    if (!updatedOrder) {
      throw createHttpError(404, '销售单不存在');
    }
    return updatedOrder;
  }

  async cancelSalesOrder(orderId: number, actor: SalesOrderActor): Promise<void> {
    const locked = await this.beginLockedSalesStateMutation(orderId, '作废');
    const { transaction, order } = locked;

    try {
      assertStandaloneSalesMutation(order, '作废');

      try {
        assertCanCancelSalesOrder(order.status);
      } catch {
        throw createHttpError(
          400,
          order.status === 'cancelled'
            ? '销售单已作废'
            : '已出库或进行中的销售单不能作废，请使用退货功能',
        );
      }

      order.status = 'cancelled';
      await order.save({ transaction });
      await logAction(
        actor.userId,
        actor.username,
        '订单管理',
        '作废销售单',
        `作废销售单 ${order.orderNo}`,
        actor.ip,
        order.id.toString(),
        'success',
        transaction,
      );
      await transaction.commit();
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }

  async deleteSalesDraft(orderId: number, actor: SalesOrderActor): Promise<SalesOrder> {
    const locked = await this.beginLockedSalesStateMutation(orderId, '删除');
    const { transaction, order } = locked;

    try {
      assertStandaloneSalesMutation(order, '删除');

      try {
        assertSalesOrderIsDraft(order.status);
      } catch {
        throw createHttpError(400, '只有草稿状态的销售单可以删除');
      }

      if (order.orderType === 'standard' && order.comprehensiveOrderId == null) {
        await markSalesCreationRequestDeleted(order, transaction);
      }
      await SalesItem.destroy({ where: { orderId: order.id }, transaction });
      await rollbackQuoteConversionBySalesOrderId(order.id, transaction);
      await order.destroy({ transaction });
      await logAction(
        actor.userId,
        actor.username,
        '订单管理',
        '删除销售单',
        `删除销售单 ${order.orderNo}`,
        actor.ip,
        order.id.toString(),
        'success',
        transaction,
      );
      await transaction.commit();
      return order;
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }
}
