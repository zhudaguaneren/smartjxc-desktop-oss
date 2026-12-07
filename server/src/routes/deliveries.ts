import { hasRetiredSalesPurchaseLink } from '../services/purchase/retiredPurchaseReferenceProbe';
import { isNonStockSalesOrder } from '../../../shared/constants/sales-order-types.runtime.js';
import { ApiError } from '../utils/errors';
import { runInTransaction } from '../services/transactionService';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import { NextFunction, Request, Response, Router } from 'express';
import { Op, type Transaction, type WhereOptions } from 'sequelize';
import Decimal from 'decimal.js';
import {
  DeliveryOrder,
  DeliveryItem,
  SalesOrder,
  SalesItem,
  Customer,
  Product,
  StockLog,
  User,
  FinanceLog,
  sequelize,
} from '../models';
import OrderCounter from '../models/OrderCounter';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { logAction } from '../utils/logger';
import { generateDailyOrderNo } from '../services/orderNumberGenerator';
import { calcDueDate } from '../utils/salesOrderState';
import {
  buildSalesItemOutboundCostUpdate,
  type SalesOutboundCostUpdate,
} from '../services/salesOutboundCost';
import {
  loadDeliveryAmountProjection,
  withDeliveryAmounts,
} from '../services/deliveryAmountAllocation';

import {
  getDeliveryQuantityLimit,
  hasCompletedSalesFulfillment,
  reserveDeliveryCreationQuantities,
  sumPendingDeliveryQuantities,
  validateDeliveryConfirmationQuantities,
} from '../services/deliveryQuantityValidation';

const router = Router();

type SalesOrderWithItems = SalesOrder & { items?: SalesItem[] };
type DeliveryListWhere = WhereOptions & {
  salesOrderId?: string | number;
  customerId?: string | number;
  status?: string;
  createdAt?: { [Op.between]: [Date, Date] };
  [Op.or]?: Array<{ deliveryNo: { [Op.like]: string } }>;
};

const getSalesItems = (order: SalesOrderWithItems | null | undefined): SalesItem[] =>
  Array.isArray(order?.items) ? order.items : [];

const isUnlinkedSplitFulfillment = async (
  order: SalesOrder,
  items: SalesItem[],
  transaction: Transaction,
): Promise<boolean> => {
  if (
    order.orderType !== 'standard' ||
    order.comprehensiveOrderId != null ||
    order.status !== 'in_progress' ||
    !order.needSplitDelivery ||
    (order.deliveryStatus !== 'pending' && order.deliveryStatus !== 'partial') ||
    items.some((item) => item.receivedQty !== 0)
  ) {
    return false;
  }

  // 计算数量前校验历史关联表已完整移除。
  return !(await hasRetiredSalesPurchaseLink(transaction, order.id));
};

const getPendingReservedQtyBySalesItemId = async (
  salesOrderId: number,
  salesItemIds: number[],
  transaction: Transaction,
): Promise<Map<number, number>> => {
  if (!salesItemIds.length) return new Map();

  const pendingDeliveryItems = await DeliveryItem.findAll({
    attributes: ['salesItemId', 'quantity'],
    where: {
      salesItemId: {
        [Op.in]: salesItemIds,
      },
    },
    include: [
      {
        model: DeliveryOrder,
        as: 'deliveryOrder',
        attributes: [],
        where: {
          salesOrderId,
          status: 'pending',
        },
        required: true,
      },
    ],
    transaction,
  });

  return sumPendingDeliveryQuantities(pendingDeliveryItems);
};

// 生成送货单号
const generateDeliveryNo = async (existingTransaction?: Transaction): Promise<string> => {
  const runInTransaction = async (t: Transaction) =>
    generateDailyOrderNo({
      orderType: 'DL',
      prefix: 'DL',
      transaction: t,
      unavailableMessage: '生成送货单号失败',
      findOrCreateCounter: async ({ orderType, counterDate, transaction }) => {
        const [counter] = await OrderCounter.findOrCreate({
          where: { orderType, counterDate },
          defaults: { orderType, counterDate, currentCounter: 0 },
          transaction,
          lock: true,
        });
        return counter;
      },
      findExistingOrderNos: async ({ orderNoPrefix, transaction }) => {
        const todayOrders = await DeliveryOrder.findAll({
          where: { deliveryNo: { [Op.like]: `${orderNoPrefix}%` } },
          attributes: ['deliveryNo'],
          transaction,
        });
        return todayOrders.map((order) => order.deliveryNo);
      },
      orderNoExists: async (deliveryNo, { transaction }) => {
        const existing = await DeliveryOrder.findOne({
          where: { deliveryNo },
          attributes: ['id'],
          transaction,
        });
        return Boolean(existing);
      },
    });

  if (existingTransaction) {
    return runInTransaction(existingTransaction);
  } else {
    return sequelize.transaction(async (t) => runInTransaction(t));
  }
};

// 获取送货单列表
router.get(
  '/',
  authMiddleware,
  requirePermission('sales:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        page = 1,
        pageSize = 10,
        salesOrderId,
        customerId,
        status,
        startDate,
        endDate,
        keyword,
      } = req.query;

      const where: DeliveryListWhere = {};

      if (typeof salesOrderId === 'string' || typeof salesOrderId === 'number') {
        where.salesOrderId = salesOrderId;
      }

      if (typeof customerId === 'string' || typeof customerId === 'number') {
        where.customerId = customerId;
      }

      if (typeof status === 'string') {
        where.status = status;
      }

      if (startDate && endDate) {
        where.createdAt = {
          [Op.between]: [
            new Date(startDate as string),
            new Date((endDate as string) + ' 23:59:59'),
          ],
        };
      }

      if (typeof keyword === 'string' && keyword) {
        where[Op.or] = [{ deliveryNo: { [Op.like]: `%${keyword}%` } }];
      }

      const { count, rows } = await DeliveryOrder.findAndCountAll({
        where,
        include: [
          {
            model: SalesOrder,
            as: 'salesOrder',
            attributes: ['id', 'orderNo', 'totalAmount'],
          },
          {
            model: Customer,
            as: 'customer',
            attributes: ['id', 'name', 'shortName'],
          },
          {
            model: User,
            as: 'creator',
            attributes: ['id', 'username', 'realName'],
          },
        ],
        order: [['createdAt', 'DESC']],
        limit: Number(pageSize),
        offset: (Number(page) - 1) * Number(pageSize),
      });

      res.json({
        success: true,
        data: {
          list: rows,
          total: count,
          page: Number(page),
          pageSize: Number(pageSize),
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 获取送货单详情
router.get(
  '/:id',
  authMiddleware,
  requirePermission('sales:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await runInTransaction(async (transaction) => {
        const order = await DeliveryOrder.findByPk(req.params.id, {
          transaction,
          include: [
            {
              model: SalesOrder,
              as: 'salesOrder',
              attributes: ['id', 'orderNo', 'totalAmount', 'snapshot_customer_name'],
            },
            {
              model: Customer,
              as: 'customer',
            },
            {
              model: User,
              as: 'creator',
              attributes: ['id', 'username', 'realName'],
            },
            {
              model: DeliveryItem,
              as: 'items',
              include: [
                {
                  model: Product,
                  as: 'product',
                  attributes: ['id', 'name', 'code', 'spec', 'unit'],
                },
                {
                  model: SalesItem,
                  as: 'salesItem',
                  attributes: ['id', 'quantity', 'receivedQty', 'deliveredQty', 'price', 'amount'],
                },
              ],
            },
          ],
        });

        if (!order) throw new ApiError(404, '送货单不存在');
        const projection = await loadDeliveryAmountProjection(order.salesOrderId, transaction);
        return withDeliveryAmounts(order, projection);
      });

      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

// 创建送货单
router.post(
  '/',
  authMiddleware,
  requirePermission('sales:edit'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { deliveryNo, salesOrder, deliveryOrder } = await runInTransaction(async (t) => {
        const {
          salesOrderId,
          expectedDate,
          deliveryAddress,
          contactPerson,
          contactPhone,
          remark,
          items,
        } = req.body;

        if (!Array.isArray(items) || items.length === 0) {
          throw new ApiError(400, '送货明细不能为空');
        }

        // 验证销售单
        const salesOrder = await SalesOrder.findByPk(salesOrderId, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });

        if (!salesOrder) {
          throw new ApiError(404, '销售单不存在');
        }

        if (isNonStockSalesOrder(salesOrder.orderType)) {
          throw new ApiError(400, '该财务结算单不能创建送货单，请从实际送货业务操作');
        }

        if (!salesOrder.needSplitDelivery) {
          throw new ApiError(400, '该销售单不是分批送货订单');
        }

        // 保留历史订单状态准入。普通分批已确认后可按订单余额创建待送单。
        const isCompleted = hasCompletedSalesFulfillment(salesOrder);
        if (
          !isCompleted &&
          salesOrder.deliveryStatus !== 'pending' &&
          salesOrder.deliveryStatus !== 'partial'
        ) {
          if (salesOrder.deliveryStatus === null) {
            throw new ApiError(400, '该订单尚未有货物到货，无法创建送货单');
          }
        }

        // 验证送货数量
        // 创建与确认送达共用销售头锁，等待锁后再读取最新数量与待送预占。
        const salesItems = await SalesItem.findAll({
          where: { orderId: salesOrder.id },
          order: [['id', 'ASC']],
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        const useOrderedQuantity =
          isCompleted || (await isUnlinkedSplitFulfillment(salesOrder, salesItems, t));
        const reservedQtyBySalesItemId = await getPendingReservedQtyBySalesItemId(
          salesOrder.id,
          salesItems.map((item) => item.id),
          t,
        );
        reserveDeliveryCreationQuantities(
          items,
          salesItems,
          useOrderedQuantity,
          reservedQtyBySalesItemId,
        );

        // 生成送货单号
        const deliveryNo = await generateDeliveryNo(t);

        // 创建送货单
        const deliveryOrder = await DeliveryOrder.create(
          {
            deliveryNo,
            salesOrderId,
            customerId: salesOrder.customerId,
            expectedDate,
            deliveryAddress: deliveryAddress || salesOrder.snapshot_customer_address,
            contactPerson: contactPerson || salesOrder.snapshot_customer_contact,
            contactPhone: contactPhone || salesOrder.snapshot_customer_phone,
            remark,
            createdBy: req.user?.userId,
          },
          { transaction: t },
        );

        // 创建送货明细
        for (const item of items) {
          const salesItem = salesItems.find(
            (salesItemCandidate) => salesItemCandidate.id === item.salesItemId,
          );
          await DeliveryItem.create(
            {
              deliveryOrderId: deliveryOrder.id,
              salesItemId: item.salesItemId,
              productId: salesItem!.productId,
              quantity: item.quantity,
              snapshot_product_name: salesItem!.snapshot_product_name,
              snapshot_product_code: salesItem!.snapshot_product_code,
              snapshot_product_spec: salesItem!.snapshot_product_spec,
              snapshot_product_unit: salesItem!.snapshot_product_unit,
            },
            { transaction: t },
          );
        }

        return { deliveryNo, salesOrder, deliveryOrder };
      });

      // 记录日志
      await logAction(
        req.user?.userId,
        req.user?.username,
        '送货管理',
        '创建送货单',
        `创建送货单 ${deliveryNo}，关联销售单 ${salesOrder.orderNo}`,
        req.ip,
        deliveryOrder.id.toString(),
      );

      res.json({
        success: true,
        message: '送货单创建成功',
        data: { id: deliveryOrder.id, deliveryNo },
      });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

// 确认送达
router.post(
  '/:id/deliver',
  authMiddleware,
  requirePermission('sales:edit'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { salesOrder, deliveryOrder } = await runInTransaction(async (t) => {
        const { deliveryDate, remark } = req.body || {};

        const deliveryOrder = await DeliveryOrder.findByPk(req.params.id, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });

        if (!deliveryOrder) {
          throw new ApiError(404, '送货单不存在');
        }

        if (deliveryOrder.status !== 'pending') {
          throw new ApiError(409, '该送货单状态无法确认送达');
        }

        const deliveryItems = await DeliveryItem.findAll({
          where: { deliveryOrderId: deliveryOrder.id },
          order: [['id', 'ASC']],
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (deliveryItems.length === 0) {
          throw new ApiError(400, '送货明细不能为空');
        }

        const salesOrder = await SalesOrder.findByPk(deliveryOrder.salesOrderId, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (!salesOrder) {
          throw new ApiError(400, '关联销售单不存在');
        }
        const salesItems = await SalesItem.findAll({
          where: { orderId: salesOrder.id },
          order: [['id', 'ASC']],
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (salesItems.length === 0) {
          throw new ApiError(400, '销售明细不能为空');
        }
        const unlinkedSplitFulfillment = await isUnlinkedSplitFulfillment(
          salesOrder,
          salesItems,
          t,
        );
        validateDeliveryConfirmationQuantities(
          deliveryItems,
          salesItems,
          salesOrder,
          unlinkedSplitFulfillment,
        );

        const productsById = new Map<number, Product>();
        const productIds = [...new Set(deliveryItems.map((item) => item.productId))].sort(
          (left, right) => left - right,
        );
        for (const productId of productIds) {
          const product = await Product.findByPk(productId, {
            transaction: t,
            lock: t.LOCK.UPDATE,
          });
          if (!product) {
            throw new ApiError(400, `商品 ${productId} 不存在`);
          }
          productsById.set(productId, product);
        }

        const availableStockByProductId = new Map(
          [...productsById.entries()].map(([productId, product]) => [productId, product.stockQty]),
        );
        const orderedDeliveryItems = [...deliveryItems].sort(
          (left, right) => left.productId - right.productId || left.id - right.id,
        );
        const outboundCostUpdates = new Map<number, SalesOutboundCostUpdate>();
        const deliveredQuantityBySalesItemId = new Map(
          salesItems.map((item) => [item.id, item.deliveredQty]),
        );
        for (const deliveryItem of orderedDeliveryItems) {
          const product = productsById.get(deliveryItem.productId)!;
          const availableStock = availableStockByProductId.get(deliveryItem.productId)!;
          if (availableStock < deliveryItem.quantity) {
            throw new ApiError(
              400,
              `商品"${deliveryItem.snapshot_product_name || product.name}"库存不足(当前: ${availableStock}, 需要: ${deliveryItem.quantity})，无法确认送达`,
            );
          }
          availableStockByProductId.set(
            deliveryItem.productId,
            availableStock - deliveryItem.quantity,
          );
          if (salesOrder.needSplitDelivery) {
            const salesItem = salesItems.find((item) => item.id === deliveryItem.salesItemId)!;
            // 先校验所有成本记录，再写库存；采购和送达共享商品行锁，取本批实际出库均价。
            try {
              const deliveredQuantity = deliveredQuantityBySalesItemId.get(salesItem.id)!;
              outboundCostUpdates.set(
                salesItem.id,
                buildSalesItemOutboundCostUpdate(
                  outboundCostUpdates.get(salesItem.id) || salesItem,
                  deliveryItem.quantity,
                  product.costPrice,
                  deliveredQuantity,
                ),
              );
              deliveredQuantityBySalesItemId.set(
                salesItem.id,
                deliveredQuantity + deliveryItem.quantity,
              );
            } catch {
              throw new ApiError(
                400,
                `商品"${product.name || deliveryItem.productId}"出库成本记录无效，无法确认送达`,
              );
            }
          }
        }

        const customer = await Customer.findByPk(salesOrder.customerId, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });

        // 扣减库存并更新已送货数量
        for (const deliveryItem of orderedDeliveryItems) {
          const salesItem = salesItems.find(
            (salesItemCandidate) => salesItemCandidate.id === deliveryItem.salesItemId,
          )!;
          const product = productsById.get(deliveryItem.productId)!;

          const beforeQty = product.stockQty;
          product.stockQty -= deliveryItem.quantity;
          await product.save({ transaction: t });

          // 记录库存日志（使用负数保持与 sales_out 类型一致）
          await StockLog.create(
            {
              productId: deliveryItem.productId,
              type: 'sales_out',
              quantity: -deliveryItem.quantity,
              beforeQty,
              afterQty: product.stockQty,
              refType: 'delivery',
              refId: deliveryOrder.id,
              remark: `送货出库 - ${deliveryOrder.deliveryNo}`,
            },
            { transaction: t },
          );

          // 更新销售明细的已送货数量
          salesItem.deliveredQty += deliveryItem.quantity;
          const outboundCost = outboundCostUpdates.get(salesItem.id);
          if (outboundCost) {
            Object.assign(salesItem, outboundCost);
          }
          await salesItem.save({ transaction: t });
        }

        // 更新送货单状态
        deliveryOrder.status = 'delivered';
        deliveryOrder.deliveryDate = deliveryDate || new Date().toISOString().slice(0, 10);
        if (remark) {
          deliveryOrder.remark =
            (deliveryOrder.remark ? deliveryOrder.remark + '\n' : '') + `送达备注: ${remark}`;
        }
        await deliveryOrder.save({ transaction: t });

        // 更新销售单送货状态
        const allDelivered = salesItems.every((item) => item.deliveredQty >= item.quantity);
        const anyDelivered = salesItems.some((item) => item.deliveredQty > 0);

        if (allDelivered) {
          salesOrder.deliveryStatus = 'completed';

          // 分批送货订单全部送完后，状态变为 completed，并生成财务记录
          if (salesOrder.status === 'in_progress') {
            salesOrder.status = 'completed';

            if (customer) {
              // 计算到期日期（基于客户账期）
              salesOrder.dueDate = calcDueDate(new Date(), customer.creditPeriod);

              // 更新客户余额（增加应收款）
              customer.balance = new Decimal(customer.balance || 0)
                .plus(new Decimal(salesOrder.totalAmount))
                .toNumber();
              await customer.save({ transaction: t });

              // 记录财务流水
              await FinanceLog.create(
                {
                  type: 'receivable',
                  targetType: 'customer',
                  targetId: salesOrder.customerId,
                  amount: Number(salesOrder.totalAmount),
                  remark: `销售出库(分批送货完成) - ${salesOrder.orderNo}`,
                  createdBy: req.user?.userId,
                  refType: 'sales_order',
                  refId: salesOrder.id,
                },
                { transaction: t },
              );
            }

            // 记录状态变更日志
            await logAction(
              req.user?.userId,
              req.user?.username,
              '订单管理',
              '分批送货完成',
              `销售单 ${salesOrder.orderNo} 全部送货完成，状态变为已完成`,
              req.ip,
              salesOrder.id.toString(),
              'success',
              getBoundStandaloneSqliteSequelize() === sequelize ? t : undefined,
            );
          }
        } else if (anyDelivered) {
          salesOrder.deliveryStatus = 'partial';

          // 首次送货时设置 dueDate，确保收款管理页面能尽早显示应收期限提醒
          if (!salesOrder.dueDate) {
            if (customer) {
              salesOrder.dueDate = calcDueDate(new Date(), customer.creditPeriod);
              console.log(
                `[Delivery] 分批送货订单 ${salesOrder.orderNo} 首次送货，设置应收期限: ${salesOrder.dueDate}`,
              );
            }
          }
        }
        await salesOrder.save({ transaction: t });

        return { salesOrder, deliveryOrder };
      });

      // 记录日志
      await logAction(
        req.user?.userId,
        req.user?.username,
        '送货管理',
        '确认送达',
        `送货单 ${deliveryOrder.deliveryNo} 确认送达`,
        req.ip,
        deliveryOrder.id.toString(),
      );

      res.json({
        success: true,
        message: '送货单已确认送达',
        data: { deliveryStatus: salesOrder.deliveryStatus },
      });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

// 取消送货单
router.post(
  '/:id/cancel',
  authMiddleware,
  requirePermission('sales:edit'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { reason, deliveryOrder } = await runInTransaction(async (t) => {
        const { reason } = req.body;

        const deliveryOrder = await DeliveryOrder.findByPk(req.params.id, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });

        if (!deliveryOrder) {
          throw new ApiError(404, '送货单不存在');
        }

        if (deliveryOrder.status !== 'pending') {
          throw new ApiError(409, '只能取消待送货状态的送货单');
        }

        deliveryOrder.status = 'cancelled';
        if (reason) {
          deliveryOrder.remark =
            (deliveryOrder.remark ? deliveryOrder.remark + '\n' : '') + `取消原因: ${reason}`;
        }
        await deliveryOrder.save({ transaction: t });

        return { reason, deliveryOrder };
      });

      // 记录日志
      await logAction(
        req.user?.userId,
        req.user?.username,
        '送货管理',
        '取消送货单',
        `取消送货单 ${deliveryOrder.deliveryNo}${reason ? `，原因: ${reason}` : ''}`,
        req.ip,
        deliveryOrder.id.toString(),
      );

      res.json({ success: true, message: '送货单已取消' });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

// 获取销售单的送货记录
router.get(
  '/by-sales/:salesOrderId',
  authMiddleware,
  requirePermission('sales:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { salesOrderId } = req.params;

      const data = await runInTransaction(async (transaction) => {
        const deliveries = await DeliveryOrder.findAll({
          where: { salesOrderId },
          transaction,
          include: [
            {
              model: DeliveryItem,
              as: 'items',
              include: [
                {
                  model: Product,
                  as: 'product',
                  attributes: ['id', 'name', 'code', 'spec', 'unit'],
                },
              ],
            },
            {
              model: User,
              as: 'creator',
              attributes: ['id', 'username', 'realName'],
            },
          ],
          order: [['createdAt', 'DESC']],
        });

        // 获取销售单的送货进度
        const salesOrder = (await SalesOrder.findByPk(salesOrderId, {
          include: [{ model: SalesItem, as: 'items' }],
          transaction,
        })) as SalesOrderWithItems | null;

        const projection = await loadDeliveryAmountProjection(Number(salesOrderId), transaction);
        const projectedDeliveries = deliveries.map((order) =>
          withDeliveryAmounts(order, projection),
        );
        let progress = null;
        if (salesOrder?.needSplitDelivery) {
          const items = getSalesItems(salesOrder);
          const isCompleted = hasCompletedSalesFulfillment(salesOrder);
          const useOrderedQuantity =
            isCompleted || (await isUnlinkedSplitFulfillment(salesOrder, items, transaction));
          const canCreate =
            !isNonStockSalesOrder(salesOrder.orderType) &&
            (isCompleted || salesOrder.deliveryStatus !== null);
          const reservedBySalesItemId = sumPendingDeliveryQuantities(
            projectedDeliveries
              .filter((delivery) => delivery.status === 'pending')
              .flatMap((delivery) => delivery.items),
          );
          progress = items.map((item) => {
            const reservedQty = reservedBySalesItemId.get(item.id) ?? 0;
            return {
              salesItemId: item.id,
              productId: item.productId,
              productName: item.snapshot_product_name,
              quantity: item.quantity,
              receivedQty: item.receivedQty,
              deliveredQty: item.deliveredQty,
              // 兼容原到货口径。可创建额度由 availableQty 单独表达。
              pendingQty: item.receivedQty - item.deliveredQty,
              remainingQty: Math.max(0, item.quantity - item.deliveredQty),
              reservedQty,
              availableQty: canCreate
                ? Math.max(0, getDeliveryQuantityLimit(item, useOrderedQuantity) - reservedQty)
                : 0,
            };
          });
        }

        return {
          deliveries: projectedDeliveries,
          progress,
          deliveryStatus: salesOrder?.deliveryStatus,
        };
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
