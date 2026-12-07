import { NextFunction, Request, Response, Router } from 'express';
import { Op } from 'sequelize';
import { sqliteOrderAmountCents } from '../../config/standaloneSqliteDecimals';
import { getBoundStandaloneSqliteSequelize } from '../../config/standaloneSqliteSequelize';
import { Customer, Product, Quote, SalesItem, SalesOrder, User } from '../../models';
import {
  authMiddleware,
  requirePermission,
  standaloneUserAuthMiddleware,
} from '../../middleware/auth';
import { getCustomerStatement } from '../../services/customerStatementService';
import { statementDate, statementDay } from '../../services/customerStatementSupport';
import { badRequest } from '../../utils/errors';
import {
  calcOrderEffectiveAmount,
  calcPendingAmount,
  calculateReturnedLineAmount,
  sumMoney,
} from '../../utils/financeCalculation';
import { getReceivableSalesStatuses, getSalesHistoryStatuses } from '../../utils/salesOrderState';
import {
  getSalesOrderItemsWithProduct,
  stripLinkedPurchaseDraftJson,
  type SalesItemWithOrder,
  type SalesOrderListRow,
  type SalesOrderWithCustomerAndItems,
  type SalesWhere,
  type UnpaidOrderPaymentStatus,
  type UnpaidOrderSummary,
} from './salesRouteSupport';

export const registerSalesQueryRoutes = (router: Router): void => {
  // 获取销售单列表
  router.get(
    '/',
    authMiddleware,
    requirePermission('sales:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const {
          page = 1,
          pageSize = 10,
          keyword,
          status,
          customerId,
          startDate,
          endDate,
          needSplitDelivery,
          deliveryStatus,
          sortField,
          sortOrder,
        } = req.query;
        const offset = (Number(page) - 1) * Number(pageSize);
        const allowedSortFields: Record<string, string> = {
          createdAt: 'createdAt',
          totalAmount: 'totalAmount',
        };
        const resolvedSortField =
          typeof sortField === 'string' && allowedSortFields[sortField]
            ? allowedSortFields[sortField]
            : 'createdAt';
        const resolvedSortOrder = sortOrder === 'ascend' ? 'ASC' : 'DESC';

        const where: SalesWhere = {};
        if (keyword) where.orderNo = { [Op.like]: `%${keyword}%` };
        if (status) {
          where.status = status;
        } else {
          where.status = { [Op.ne]: 'cancelled' };
        }
        if (customerId) where.customerId = customerId;
        if (needSplitDelivery !== undefined) {
          const normalizedNeedSplitDelivery = String(needSplitDelivery).trim().toLowerCase();
          if (['true', '1', 'yes'].includes(normalizedNeedSplitDelivery)) {
            where.needSplitDelivery = true;
          } else if (['false', '0', 'no'].includes(normalizedNeedSplitDelivery)) {
            where.needSplitDelivery = false;
          }
        }
        if (deliveryStatus) {
          const deliveryStatusList = String(deliveryStatus)
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length > 0);

          if (deliveryStatusList.length === 1) {
            where.deliveryStatus = deliveryStatusList[0];
          } else if (deliveryStatusList.length > 1) {
            where.deliveryStatus = { [Op.in]: deliveryStatusList };
          }
        }
        if (startDate || endDate) {
          const createdAt: Record<string | symbol, Date> = {};
          if (startDate) createdAt[Op.gte] = new Date(String(startDate));
          if (endDate) createdAt[Op.lte] = new Date(`${String(endDate)}T23:59:59`);
          where.createdAt = createdAt;
        }

        const { count, rows } = await SalesOrder.findAndCountAll({
          where,
          include: [
            { model: Customer, as: 'customer' },
            { model: Quote, as: 'quote' },
            { model: User, as: 'creator', attributes: ['id', 'username', 'realName'] },
          ],
          offset,
          limit: Number(pageSize),
          order:
            getBoundStandaloneSqliteSequelize() && resolvedSortField === 'totalAmount'
              ? [
                  [sqliteOrderAmountCents('SalesOrder.total_amount'), resolvedSortOrder],
                  ['id', 'ASC'],
                ]
              : [[resolvedSortField, resolvedSortOrder]],
          distinct: true,
        });

        const resultRows = rows.map((row) => {
          const order = row.toJSON() as unknown as SalesOrderListRow;
          const publicRow = stripLinkedPurchaseDraftJson(order);
          return publicRow;
        });
        res.json({
          success: true,
          data: { list: resultRows, total: count, page: Number(page), pageSize: Number(pageSize) },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 获取产品销售历史（按客户分组统计）
  router.get(
    '/product-history',
    authMiddleware,
    requirePermission('sales:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { productId } = req.query;

        if (!productId) {
          return res.status(400).json({ success: false, message: '请选择产品' });
        }

        // 获取产品信息
        const product = await Product.findByPk(Number(productId));
        if (!product) {
          return res.status(404).json({ success: false, message: '产品不存在' });
        }

        // 查询该产品的所有销售记录（只查已完成的订单）
        const salesItems = (await SalesItem.findAll({
          where: { productId: Number(productId) },
          include: [
            {
              model: SalesOrder,
              as: 'order',
              where: { status: { [Op.in]: getSalesHistoryStatuses() } },
              include: [{ model: Customer, as: 'customer' }],
            },
          ],
        })) as SalesItemWithOrder[];

        // 按客户分组统计
        const customerMap = new Map<
          number,
          {
            customerId: number;
            customerName: string;
            orderIds: Set<number>;
            totalQuantity: number;
            totalAmount: number;
            lastSaleDate: Date;
          }
        >();

        for (const item of salesItems) {
          const order = item.order;
          const customer = order?.customer;
          if (!order || !customer) continue;
          const orderId = Number(order.id);
          const quantity = Number(item.quantity || 0);
          const returnedQty = Number(item.returnedQty || 0);
          const netQuantity = Math.max(0, quantity - returnedQty);
          if (netQuantity <= 0) continue;

          const customerId = customer.id;
          const existing = customerMap.get(customerId);

          if (existing) {
            existing.orderIds.add(orderId);
            existing.totalQuantity += netQuantity;
            existing.totalAmount += Number(item.price || 0) * netQuantity;
            if (new Date(order.createdAt) > existing.lastSaleDate) {
              existing.lastSaleDate = new Date(order.createdAt);
            }
          } else {
            customerMap.set(customerId, {
              customerId,
              customerName: customer.shortName || customer.name,
              orderIds: new Set([orderId]),
              totalQuantity: netQuantity,
              totalAmount: Number(item.price || 0) * netQuantity,
              lastSaleDate: new Date(order.createdAt),
            });
          }
        }

        // 转换为数组并按销售金额降序排列
        const history = Array.from(customerMap.values())
          .map((item) => ({
            customerId: item.customerId,
            customerName: item.customerName,
            salesCount: item.orderIds.size,
            totalQuantity: item.totalQuantity,
            totalAmount: item.totalAmount,
            lastSaleDate: item.lastSaleDate,
          }))
          .sort((a, b) => b.totalAmount - a.totalAmount);

        // 计算总计
        const totalCustomers = history.length;
        const totalQuantity = history.reduce((sum, h) => sum + h.totalQuantity, 0);
        const totalAmount = history.reduce((sum, h) => sum + h.totalAmount, 0);

        res.json({
          success: true,
          data: {
            product: {
              id: product.id,
              name: product.name,
              code: product.code,
            },
            totalCustomers,
            totalQuantity,
            totalAmount,
            history,
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 获取客户未收款销售单列表（用于对账）
  router.get(
    '/unpaid-orders',
    authMiddleware,
    requirePermission('sales:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { customerId, paymentStatus = 'all' } = req.query;

        const where: {
          status: Array<'in_progress' | 'completed' | 'partially_returned'>;
          customerId?: number;
        } = {
          status: getReceivableSalesStatuses(),
        };

        if (customerId) {
          where.customerId = Number(customerId);
        }

        const orders = (await SalesOrder.findAll({
          where,
          include: [
            { model: Customer, as: 'customer' },
            {
              model: SalesItem,
              as: 'items',
              include: [{ model: Product, as: 'product' }],
            },
          ],
          attributes: [
            'id',
            'orderNo',
            'customerId',
            'totalAmount',
            'receivedAmount',
            'createdAt',
            'dueDate',
          ],
          order: [['createdAt', 'DESC']],
        })) as SalesOrderWithCustomerAndItems[];

        // 根据收款状态筛选
        let filteredOrders: UnpaidOrderSummary[] = orders.map((order) => {
          const orderItems = getSalesOrderItemsWithProduct(order);
          const returnedAmount = sumMoney(
            orderItems.map((item) => calculateReturnedLineAmount(item, item.returnedQty || 0)),
          );
          const total = calcOrderEffectiveAmount(order.totalAmount, returnedAmount);
          const received = Number(order.receivedAmount);
          const unpaid = calcPendingAmount(total, received);
          let status: UnpaidOrderPaymentStatus = 'paid';
          if (unpaid <= 0) status = 'paid';
          else if (received === 0) status = 'unpaid';
          else status = 'partial';

          return {
            id: order.id,
            orderNo: order.orderNo,
            customerId: order.customerId,
            customerName: order.customer?.shortName || order.customer?.name || '-',
            totalAmount: total,
            receivedAmount: received,
            unpaidAmount: Math.max(0, unpaid), // 确保不为负数
            paymentStatus: status,
            createdAt: order.createdAt,
            dueDate: order.dueDate || null,
            items: orderItems
              .filter((item) => {
                const actualQty = item.quantity - (item.returnedQty || 0);
                return actualQty > 0;
              })
              .map((item) => ({
                productName: item.snapshot_product_name || item.product?.name,
                quantity: item.quantity - (item.returnedQty || 0),
                unit: item.snapshot_product_unit || item.product?.unit,
              })),
          };
        });

        // 筛选
        if (paymentStatus === 'unpaid') {
          filteredOrders = filteredOrders.filter((o) => o.paymentStatus === 'unpaid');
        } else if (paymentStatus === 'partial') {
          filteredOrders = filteredOrders.filter((o) => o.paymentStatus === 'partial');
        } else if (paymentStatus === 'outstanding') {
          // 未收清（包含未收款和部分收款）
          filteredOrders = filteredOrders.filter((o) => o.paymentStatus !== 'paid');
        }

        // 计算汇总
        const summary = {
          totalCount: filteredOrders.length,
          totalAmount: sumMoney(filteredOrders.map((o) => o.totalAmount)),
          receivedAmount: sumMoney(filteredOrders.map((o) => o.receivedAmount)),
          unpaidAmount: sumMoney(filteredOrders.map((o) => o.unpaidAmount)),
        };

        res.json({
          success: true,
          data: {
            list: filteredOrders,
            summary,
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 获取销售对账单
  router.get(
    '/reconciliation',
    standaloneUserAuthMiddleware,
    requirePermission('sales:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { customerId, startDate, endDate } = req.query;
        const validDay = (value: unknown): value is string =>
          typeof value === 'string' &&
          /^(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(value) &&
          Number.isFinite(statementDate(value).getTime()) &&
          statementDay(statementDate(value)) === value;
        if (
          typeof customerId !== 'string' ||
          !/^\d+$/.test(customerId) ||
          !Number.isSafeInteger(Number(customerId)) ||
          Number(customerId) <= 0 ||
          !validDay(startDate) ||
          !validDay(endDate) ||
          startDate > endDate
        ) {
          throw badRequest('请选择有效客户及完整的日期范围');
        }
        const statement = await getCustomerStatement(
          Number(customerId),
          { startDate, endDate },
          1,
          5000,
        );
        if (statement.total > 5000) throw badRequest('对账记录超过 5000 条，请缩小日期范围后打印');
        const typeMap = {
          purchase: 'sales_order',
          receipt: 'payment',
          return: 'sales_return',
          refund: 'refund',
          adjustment: 'adjustment',
        } as const;
        const summary = statement.summary;
        res.json({
          success: true,
          data: {
            openingBalance: summary.openingBalance,
            closingBalance: summary.closingBalance,
            periodSalesTotal: summary.purchaseAmount,
            periodReceivedTotal: summary.receiptAmount,
            periodReturnTotal: summary.returnAmount,
            periodRefundTotal: summary.refundAmount,
            periodAdjustmentTotal: summary.adjustmentAmount,
            basis: statement.basis,
            hasDiscrepancy: statement.hasDiscrepancy,
            transactions: statement.list.map((row) => ({
              id: row.id,
              date: row.date,
              type: typeMap[row.type],
              documentNo: row.orderNo || '-',
              debit: Math.max(0, row.balanceChange),
              credit: Math.max(0, -row.balanceChange),
              balance: row.balance,
              remark: row.remark,
            })),
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 获取销售统计数据（全局统计，不受分页影响）
  // 注意：此路由必须在 /:id 路由之前定义，否则 'stats' 会被当作 id 参数
  router.get(
    '/stats',
    authMiddleware,
    requirePermission('sales:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { customerId, startDate, endDate, status, keyword } = req.query;

        const where: SalesWhere = {};

        if (status) {
          where.status = status;
        } else {
          // 默认排除已取消的订单
          where.status = { [Op.ne]: 'cancelled' };
        }

        if (keyword) where.orderNo = { [Op.like]: `%${keyword}%` };
        if (customerId) where.customerId = customerId;
        if (startDate || endDate) {
          const createdAt: Record<string | symbol, Date> = {};
          if (startDate) createdAt[Op.gte] = new Date(String(startDate));
          if (endDate) createdAt[Op.lte] = new Date(`${String(endDate)}T23:59:59`);
          where.createdAt = createdAt;
        }

        const orders = await SalesOrder.findAll({
          where,
          attributes: ['totalAmount', 'receivedAmount', 'returnedAmount'],
        });

        // 计算统计数据
        const stats = orders.reduce(
          (acc, order) => {
            const totalAmount = Number(order.totalAmount) || 0;
            const returnedAmount = Number(order.returnedAmount) || 0;
            const receivedAmount = Number(order.receivedAmount) || 0;
            const effectiveAmount = calcOrderEffectiveAmount(totalAmount, returnedAmount);

            acc.totalAmount = sumMoney([acc.totalAmount, effectiveAmount]);
            acc.receivedAmount = sumMoney([acc.receivedAmount, receivedAmount]);
            acc.totalCount += 1;
            return acc;
          },
          { totalAmount: 0, receivedAmount: 0, totalCount: 0, pendingAmount: 0 },
        );

        stats.pendingAmount = calcPendingAmount(stats.totalAmount, stats.receivedAmount);

        res.json({ success: true, data: stats });
      } catch (error) {
        next(error);
      }
    },
  );
};
