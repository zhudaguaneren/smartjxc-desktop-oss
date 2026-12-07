import { hasRetiredSalesPurchaseLink } from '../services/purchase/retiredPurchaseReferenceProbe';
import { Router, Request, Response, NextFunction } from 'express';
import { isNonStockSalesOrder } from '../../../shared/constants/sales-order-types.runtime.js';
import {
  SalesOrder,
  SalesItem,
  DeliveryOrder,
  DeliveryItem,
  Customer,
  User,
  sequelize,
} from '../models';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { Op, Transaction } from 'sequelize';
import {
  getDeliveryQuantityLimit,
  hasCompletedSalesFulfillment,
  isUnlinkedSplitQuantityCandidate,
  sumPendingDeliveryQuantities,
} from '../services/deliveryQuantityValidation';

const router = Router();

type SalesOrderWithRelations = SalesOrder & {
  salesCustomer?: Customer | null;
  creator?: User | null;
  items?: SalesItem[];
};

type PendingDeliverySummary = {
  id: number;
  orderNo: string;
  type: 'delivery';
  typeName: '待送货';
  customerName: string;
  totalAmount: number;
  createdAt: Date;
  updatedAt: Date;
  creatorName: string;
  deliveryStatus: string | null | undefined;
  deliveryStatusName: '待送货' | '部分送货';
  totalQty: number;
  receivedQty: number;
  deliveredQty: number;
  pendingQty: number;
  availableQty: number;
  progress: number;
  daysSinceUpdate: number;
  isOverdue: boolean;
};

const getCreatorName = (creator?: User | null): string =>
  creator?.realName || creator?.username || '未知';

const getSalesCustomerName = (order: SalesOrderWithRelations): string =>
  order.salesCustomer?.shortName || order.salesCustomer?.name || '未知客户';

const getSalesItems = (order: SalesOrderWithRelations): SalesItem[] =>
  Array.isArray(order.items) ? order.items : [];

async function readDeliveryAvailability(
  orders: SalesOrderWithRelations[],
  transaction: Transaction,
): Promise<Map<number, number>> {
  const candidates = new Set<number>();
  const orderIdByItemId = new Map<number, number>();
  for (const order of orders) {
    const items = getSalesItems(order);
    if (isUnlinkedSplitQuantityCandidate(order, items)) candidates.add(order.id);
    for (const item of items) orderIdByItemId.set(item.id, order.id);
  }

  const linkedOrderIds = new Set<number>();
  for (const salesOrderId of [...candidates].sort((left, right) => left - right)) {
    if (await hasRetiredSalesPurchaseLink(transaction, salesOrderId)) {
      linkedOrderIds.add(salesOrderId);
    }
  }
  const pendingItems = orderIdByItemId.size
    ? ((await DeliveryItem.findAll({
        attributes: ['salesItemId', 'quantity'],
        where: { salesItemId: { [Op.in]: [...orderIdByItemId.keys()] } },
        include: [
          {
            model: DeliveryOrder,
            as: 'deliveryOrder',
            attributes: ['salesOrderId'],
            where: {
              salesOrderId: { [Op.in]: orders.map((order) => order.id) },
              status: 'pending',
            },
            required: true,
          },
        ],
        transaction,
      })) as (DeliveryItem & { deliveryOrder?: Pick<DeliveryOrder, 'salesOrderId'> })[])
    : [];
  const reserved = sumPendingDeliveryQuantities(
    pendingItems.filter(
      ({ salesItemId, deliveryOrder }) =>
        deliveryOrder && orderIdByItemId.get(salesItemId) === deliveryOrder.salesOrderId,
    ),
  );

  return new Map(
    orders.map((order) => {
      if (isNonStockSalesOrder(order.orderType)) return [order.id, 0];
      const useOrdered =
        hasCompletedSalesFulfillment(order) ||
        (candidates.has(order.id) && !linkedOrderIds.has(order.id));
      const available = getSalesItems(order).reduce(
        (total, item) =>
          total +
          Math.max(0, getDeliveryQuantityLimit(item, useOrdered) - (reserved.get(item.id) ?? 0)),
        0,
      );
      return [order.id, available];
    }),
  );
}

async function readPendingDeliveryProjection() {
  return sequelize.transaction(
    {
      isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
      readOnly: true,
      logging: false,
    },
    async (transaction) => {
      const orders = (await SalesOrder.findAll({
        where: {
          needSplitDelivery: true,
          deliveryStatus: { [Op.in]: ['pending', 'partial'] },
        },
        include: [
          { model: Customer, as: 'salesCustomer', attributes: ['id', 'name', 'shortName'] },
          { model: User, as: 'creator', attributes: ['id', 'username', 'realName'] },
          { model: SalesItem, as: 'items' },
        ],
        order: [['updatedAt', 'DESC']],
        limit: 50,
        transaction,
      })) as SalesOrderWithRelations[];
      return { orders, availability: await readDeliveryAvailability(orders, transaction) };
    },
  );
}

router.get(
  '/',
  authMiddleware,
  requirePermission('pending:view'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const { orders: pendingDeliverySales, availability } = await readPendingDeliveryProjection();
      const pendingDeliveries: PendingDeliverySummary[] = pendingDeliverySales.map((order) => {
        const items = getSalesItems(order);
        const totalQty = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
        const deliveredQty = items.reduce((sum, item) => sum + Number(item.deliveredQty || 0), 0);
        const receivedQty = items.reduce((sum, item) => sum + Number(item.receivedQty || 0), 0);

        // 计算超期天数（从最后更新时间算起）
        const daysSinceUpdate = Math.floor(
          (new Date().getTime() - new Date(order.updatedAt).getTime()) / (1000 * 60 * 60 * 24),
        );

        return {
          id: order.id,
          orderNo: order.orderNo,
          type: 'delivery',
          typeName: '待送货',
          customerName: getSalesCustomerName(order),
          totalAmount: Number(order.totalAmount || 0),
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          creatorName: getCreatorName(order.creator),
          deliveryStatus: order.deliveryStatus,
          deliveryStatusName: order.deliveryStatus === 'pending' ? '待送货' : '部分送货',
          totalQty,
          receivedQty,
          deliveredQty,
          pendingQty: receivedQty - deliveredQty, // 保留原到货口径
          availableQty: availability.get(order.id) ?? 0,
          progress: totalQty > 0 ? Math.round((deliveredQty / totalQty) * 100) : 0,
          daysSinceUpdate,
          isOverdue: daysSinceUpdate > 7, // 超过7天视为超期
        };
      });

      res.json({
        success: true,
        data: {
          pendingDeliveries: {
            orders: pendingDeliveries,
            total: pendingDeliveries.length,
            overdueCount: pendingDeliveries.filter((order) => order.isOverdue).length,
          },
          totalCount: pendingDeliveries.length,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 获取待办事项数量（用于菜单徽标）
router.get(
  '/count',
  authMiddleware,
  requirePermission('pending:view'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const pendingDeliveryCount = await SalesOrder.count({
        where: {
          needSplitDelivery: true,
          deliveryStatus: { [Op.in]: ['pending', 'partial'] },
        },
      });

      res.json({
        success: true,
        data: {
          pendingDeliveryCount,
          totalCount: pendingDeliveryCount,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
