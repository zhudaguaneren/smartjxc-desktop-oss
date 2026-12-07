import { NextFunction, Request, Response, Router } from 'express';
import { Op, Transaction } from 'sequelize';
import { FinanceLog, Product, PurchaseOrder, SalesItem, SalesOrder, sequelize } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import {
  FINANCIAL_PURCHASE_ORDER_STATUSES,
  FINANCIAL_SALES_ORDER_STATUSES,
} from '../../utils/financeRecognition';
import {
  buildDateRangeWhere,
  calculateSalesOrderProfitMetricsMap,
  type PurchaseFinanceOrder,
  type QueryWhere,
  type SalesFinanceOrder,
} from './financeRouteSupport';
import { financeAccountBalanceService } from '../../services/financeAccountBalanceService';
import { calcOrderEffectiveAmount, sumMoney } from '../../utils/financeCalculation';
import { isCustomerFundSalesOrder } from '../../../../shared/constants/sales-order-types.runtime.js';

export const registerFinanceReportRoutes = (router: Router): void => {
  // 获取财务统计摘要（基于订单，与销售、采购管理数据保持一致）
  router.get(
    '/summary',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { startDate, endDate } = req.query;
        const logWhere: QueryWhere = {};
        const summaryLogDateRange = buildDateRangeWhere(startDate, endDate);
        if (summaryLogDateRange.errorMessage) {
          return res
            .status(400)
            .json({ success: false, message: summaryLogDateRange.errorMessage });
        }
        if (summaryLogDateRange.createdAt) {
          logWhere.createdAt = summaryLogDateRange.createdAt;
        }
        const data = await sequelize.transaction(
          { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
          async (transaction) => {
            const [
              salesOrders,
              purchaseOrders,
              customerBalances,
              supplierBalances,
              allCashLogs,
              periodLogs,
            ] = await Promise.all([
              SalesOrder.findAll({
                where: { status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] } },
                transaction,
              }),
              PurchaseOrder.findAll({
                where: { status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] } },
                transaction,
              }),
              financeAccountBalanceService.getCustomerBalances({ transaction }),
              financeAccountBalanceService.getSupplierBalances({ transaction }),
              FinanceLog.findAll({
                where: { type: { [Op.in]: ['receive', 'pay'] } },
                transaction,
              }),
              FinanceLog.findAll({ where: logWhere, transaction }),
            ]);
            const totalSales = sumMoney(
              salesOrders
                .filter((order) => !isCustomerFundSalesOrder(order.orderType))
                .map((order) =>
                  calcOrderEffectiveAmount(
                    order.totalAmount,
                    (order as SalesFinanceOrder).returnedAmount,
                  ),
                ),
            );
            const totalPurchase = sumMoney(
              purchaseOrders.map((order) =>
                calcOrderEffectiveAmount(
                  order.totalAmount,
                  (order as PurchaseFinanceOrder).returnedAmount,
                ),
              ),
            );
            const totalReceived = sumMoney(
              allCashLogs.filter((log) => log.type === 'receive').map((log) => log.amount),
            );
            const totalPaid = sumMoney(
              allCashLogs.filter((log) => log.type === 'pay').map((log) => log.amount),
            );
            const periodReceived = sumMoney(
              periodLogs.filter((log) => log.type === 'receive').map((log) => log.amount),
            );
            const periodPaid = sumMoney(
              periodLogs.filter((log) => log.type === 'pay').map((log) => log.amount),
            );
            return {
              totalReceivable: customerBalances.summary.positiveBalance,
              totalPayable: supplierBalances.summary.positiveBalance,
              totalSales,
              totalReceived,
              totalPurchase,
              totalPaid,
              periodReceived,
              periodPaid,
              netCashFlow: sumMoney([totalReceived, -totalPaid]),
            };
          },
        );

        res.json({ success: true, data });
      } catch (error) {
        next(error);
      }
    },
  );

  // 获取财务报表汇总数据（专业财务报表使用，数据准确性优化）
  router.get(
    '/report-summary',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { startDate, endDate } = req.query;
        const periodSalesWhere: QueryWhere = {
          status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] },
        };
        const periodSalesDateRange = buildDateRangeWhere(startDate, endDate);
        if (periodSalesDateRange.errorMessage) {
          return res
            .status(400)
            .json({ success: false, message: periodSalesDateRange.errorMessage });
        }
        if (periodSalesDateRange.createdAt) {
          periodSalesWhere.createdAt = periodSalesDateRange.createdAt;
        }
        const periodPurchaseWhere: QueryWhere = {
          status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] },
        };
        const periodPurchaseDateRange = buildDateRangeWhere(startDate, endDate);
        if (periodPurchaseDateRange.errorMessage) {
          return res
            .status(400)
            .json({ success: false, message: periodPurchaseDateRange.errorMessage });
        }
        if (periodPurchaseDateRange.createdAt) {
          periodPurchaseWhere.createdAt = periodPurchaseDateRange.createdAt;
        }
        const logWhere: QueryWhere = {};
        const financeLogDateRange = buildDateRangeWhere(startDate, endDate);
        if (financeLogDateRange.errorMessage) {
          return res
            .status(400)
            .json({ success: false, message: financeLogDateRange.errorMessage });
        }
        if (financeLogDateRange.createdAt) {
          logWhere.createdAt = financeLogDateRange.createdAt;
        }
        const data = await sequelize.transaction(
          { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
          async (transaction) => {
            const salesInclude = [
              {
                model: SalesItem,
                as: 'items',
                include: [{ model: Product, as: 'product' }],
              },
            ];
            const [
              allSalesOrders,
              allPurchaseOrders,
              periodSalesOrders,
              periodPurchaseOrders,
              customerBalances,
              supplierBalances,
              allCashLogs,
              financeLogs,
            ] = await Promise.all([
              SalesOrder.findAll({
                where: { status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] } },
                include: salesInclude,
                transaction,
              }),
              PurchaseOrder.findAll({
                where: { status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] } },
                transaction,
              }),
              SalesOrder.findAll({ where: periodSalesWhere, include: salesInclude, transaction }),
              PurchaseOrder.findAll({ where: periodPurchaseWhere, transaction }),
              financeAccountBalanceService.getCustomerBalances({ transaction }),
              financeAccountBalanceService.getSupplierBalances({ transaction }),
              FinanceLog.findAll({
                where: { type: { [Op.in]: ['receive', 'pay'] } },
                transaction,
              }),
              FinanceLog.findAll({ where: logWhere, transaction }),
            ]);
            const [allProfitMetrics, periodProfitMetrics] = await Promise.all([
              calculateSalesOrderProfitMetricsMap(
                allSalesOrders as SalesFinanceOrder[],
                transaction,
              ),
              calculateSalesOrderProfitMetricsMap(
                periodSalesOrders as SalesFinanceOrder[],
                transaction,
              ),
            ]);
            const recognizedProfit = (
              orders: typeof allSalesOrders,
              metrics: Awaited<ReturnType<typeof calculateSalesOrderProfitMetricsMap>>,
            ) => ({
              sales: sumMoney(
                orders.map((order) => metrics.get(Number(order.id))?.effectiveSalesAmount ?? 0),
              ),
              profit: sumMoney(
                orders.map((order) => {
                  const item = metrics.get(Number(order.id));
                  return item && !item.hasMissingCost ? item.grossProfit : 0;
                }),
              ),
            });
            const cumulative = recognizedProfit(allSalesOrders, allProfitMetrics);
            const period = recognizedProfit(periodSalesOrders, periodProfitMetrics);
            const totalPurchase = sumMoney(
              allPurchaseOrders.map((order) =>
                calcOrderEffectiveAmount(
                  order.totalAmount,
                  (order as PurchaseFinanceOrder).returnedAmount,
                ),
              ),
            );
            const periodPurchase = sumMoney(
              periodPurchaseOrders.map((order) =>
                calcOrderEffectiveAmount(
                  order.totalAmount,
                  (order as PurchaseFinanceOrder).returnedAmount,
                ),
              ),
            );
            const totalReceived = sumMoney(
              allCashLogs.filter((log) => log.type === 'receive').map((log) => log.amount),
            );
            const totalPaid = sumMoney(
              allCashLogs.filter((log) => log.type === 'pay').map((log) => log.amount),
            );
            const periodReceived = sumMoney(
              financeLogs.filter((log) => log.type === 'receive').map((log) => log.amount),
            );
            const periodPaid = sumMoney(
              financeLogs.filter((log) => log.type === 'pay').map((log) => log.amount),
            );
            const totalReceivable = customerBalances.summary.positiveBalance;
            const totalPayable = supplierBalances.summary.positiveBalance;
            return {
              totalReceivable,
              totalPayable,
              netAssets: sumMoney([totalReceivable, -totalPayable]),
              totalSales: cumulative.sales,
              totalReceived,
              salesReceivable: totalReceivable,
              totalPurchase,
              totalPaid,
              purchasePayable: totalPayable,
              periodSales: period.sales,
              periodPurchase,
              periodReceived,
              periodPaid,
              periodGrossProfit: period.profit,
              periodNetCashFlow: sumMoney([periodReceived, -periodPaid]),
              totalGrossProfit: cumulative.profit,
              netCashFlow: sumMoney([totalReceived, -totalPaid]),
              receiveRate: cumulative.sales > 0 ? (totalReceived / cumulative.sales) * 100 : 0,
              payRate: totalPurchase > 0 ? (totalPaid / totalPurchase) * 100 : 0,
              grossProfitRate:
                cumulative.sales > 0 ? (cumulative.profit / cumulative.sales) * 100 : 0,
            };
          },
        );

        res.json({ success: true, data });
      } catch (error) {
        next(error);
      }
    },
  );
};
