import { NextFunction, Request, Response, Router } from 'express';
import { Op } from 'sequelize';
import { Customer, Product, SalesItem, SalesOrder } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { FINANCIAL_SALES_ORDER_STATUSES } from '../../utils/financeRecognition';
import { escapeLikePattern } from '../../utils/escapeLike';
import {
  buildDateRangeWhere,
  buildSalesOrderProfitMetrics,
  calculateSalesOrderProfitMetricsMap,
  formatMoney,
  type QueryWhere,
  type SalesFinanceOrder,
} from './financeRouteSupport';

export const registerFinanceProfitRoutes = (router: Router): void => {
  // 订单利润表
  router.get(
    '/order-profits',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page = 1, pageSize = 10, startDate, endDate, keyword } = req.query;
        const offset = (Number(page) - 1) * Number(pageSize);

        // Filter conditions (包含进行中、已完成和部分退货的订单)
        const where: QueryWhere = {
          status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] },
        };

        const orderProfitDateRange = buildDateRangeWhere(startDate, endDate);
        if (orderProfitDateRange.errorMessage) {
          return res
            .status(400)
            .json({ success: false, message: orderProfitDateRange.errorMessage });
        }
        if (orderProfitDateRange.createdAt) {
          const createdAt = orderProfitDateRange.createdAt;
          where.createdAt = createdAt;
        }

        if (keyword) {
          // User request: Only search by Customer Name
          // We rely on the include[Customer].where logic below
        }

        const { count, rows: orders } = await SalesOrder.findAndCountAll({
          where,
          include: [
            {
              model: Customer,
              as: 'customer',
              where: keyword
                ? {
                    [Op.or]: [
                      { name: { [Op.like]: `%${escapeLikePattern(String(keyword))}%` } },
                      { contact: { [Op.like]: `%${escapeLikePattern(String(keyword))}%` } },
                    ],
                  }
                : undefined,
              required: !!keyword,
            },
            {
              model: SalesItem,
              as: 'items',
              include: [{ model: Product, as: 'product' }],
            },
          ],
          offset,
          limit: Number(pageSize),
          order: [['createdAt', 'DESC']],
          distinct: true,
        });

        const typedOrders = orders as SalesFinanceOrder[];
        const profitMetricsByOrderId = await calculateSalesOrderProfitMetricsMap(typedOrders);
        const list = [];
        for (const order of typedOrders) {
          const profitMetrics = profitMetricsByOrderId.get(Number(order.id));
          if (!profitMetrics) {
            continue;
          }

          list.push({
            id: order.id,
            orderNo: order.orderNo,
            customerName: order.customer?.shortName || order.customer?.name || '-',
            createdAt: order.createdAt,
            salesAmount: profitMetrics.effectiveSalesAmount.toFixed(2),
            originalSalesAmount: profitMetrics.originalSalesAmount.toFixed(2),
            returnedAmount: profitMetrics.returnedAmount.toFixed(2),
            costAmount: profitMetrics.totalCost.toFixed(2),
            businessFee: profitMetrics.businessFee.toFixed(2),
            taxCost: profitMetrics.taxCost.toFixed(2),
            transportationCost: profitMetrics.transportationCost.toFixed(2),
            grossProfit: profitMetrics.grossProfit.toFixed(2),
            profitRate: profitMetrics.profitRate.toFixed(2),
            costStatus: profitMetrics.costStatus,
            costMissing: profitMetrics.hasMissingCost,
          });
        }

        res.json({
          success: true,
          data: {
            list,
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

  router.get(
    '/order-profits/:id/detail',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const salesOrderId = Number(req.params.id);
        if (!Number.isInteger(salesOrderId) || salesOrderId <= 0) {
          return res.status(400).json({ success: false, message: '订单 ID 无效' });
        }

        const order = (await SalesOrder.findByPk(salesOrderId, {
          include: [
            {
              model: Customer,
              as: 'customer',
            },
            {
              model: SalesItem,
              as: 'items',
              include: [{ model: Product, as: 'product' }],
            },
          ],
        })) as SalesFinanceOrder | null;

        if (
          !order ||
          !new Set<string>([...FINANCIAL_SALES_ORDER_STATUSES]).has(String(order.status || ''))
        ) {
          return res.status(404).json({ success: false, message: '订单不存在' });
        }

        const metrics = buildSalesOrderProfitMetrics(order);
        if (!metrics) {
          return res.status(404).json({ success: false, message: '订单不存在' });
        }

        res.json({
          success: true,
          data: {
            id: order.id,
            orderNo: order.orderNo,
            customerName: order.customer?.shortName || order.customer?.name || '-',
            createdAt: order.createdAt,
            status: order.status,
            originalSalesAmount: formatMoney(metrics.originalSalesAmount),
            returnedAmount: formatMoney(metrics.returnedAmount),
            salesAmount: formatMoney(metrics.effectiveSalesAmount),
            costAmount: formatMoney(metrics.totalCost),
            businessFee: formatMoney(metrics.businessFee),
            taxCost: formatMoney(metrics.taxCost),
            transportationCost: formatMoney(metrics.transportationCost),
            extraCostTotal: formatMoney(metrics.extraCosts),
            grossProfit: formatMoney(metrics.grossProfit),
            profitRate: formatMoney(metrics.profitRate),
            hasMissingCost: metrics.hasMissingCost,
            missingCostItemCount: metrics.missingCostItemCount,
            costStatus: metrics.costStatus,
            items: metrics.items.map((item) => ({
              id: item.id,
              productId: item.productId,
              productCode: item.productCode,
              productName: item.productName,
              productSpec: item.productSpec,
              unit: item.unit,
              salePrice: formatMoney(item.salePrice),
              originalQuantity: item.originalQuantity,
              returnedQuantity: item.returnedQuantity,
              effectiveQuantity: item.effectiveQuantity,
              salesAmount: formatMoney(item.salesAmount),
              costUnitPrice: item.costUnitPrice ? formatMoney(item.costUnitPrice) : null,
              costAmount: formatMoney(item.costAmount),
              grossProfit: formatMoney(item.grossProfit),
              allocatedExtraCost: formatMoney(item.allocatedExtraCost),
              netProfit: formatMoney(item.netProfit),
              profitRate: formatMoney(item.profitRate),
              costSource: item.costSource,
              costMissing: item.costMissing,
            })),
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );
};
