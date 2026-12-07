import type { Router, Request, Response, NextFunction } from 'express';
import { QueryTypes } from 'sequelize';
import { query } from 'express-validator';
import Decimal from 'decimal.js';
import { ExactDecimal } from '../../config/standaloneSqliteDecimals';
import { getBoundStandaloneSqliteSequelize } from '../../config/standaloneSqliteSequelize';
import { Product, sequelize } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { logger } from '../../utils/logger';
import {
  PURCHASE_REPORT_INCLUDED_STATUSES,
  buildSupplierBreakdown,
  buildPriceComparison,
  type SupplierBreakdownQueryRow,
} from '../../utils/purchaseReportAnalysis';
import { financeAccountBalanceService } from '../../services/financeAccountBalanceService';
import {
  toNumber,
  toIsoDate,
  toMoneyDecimal,
  type NumericLike,
  type DateLike,
  type DashboardTrendRow,
  type DashboardTopProductRow,
  type DateRangeReplacements,
} from './reportSupport';

import {
  readStandaloneSqlitePurchaseReport,
  sqlitePurchaseReportScope,
} from './sqlitePurchaseReport';

const requirePurchaseReportView = requirePermission('purchases:report');

type DashboardProductTrendRow = {
  date?: DateLike;
  quantity?: NumericLike;
  amount?: NumericLike;
  avg_price?: NumericLike;
  min_price?: NumericLike;
  max_price?: NumericLike;
};

type DashboardPurchaseRecordRow = {
  date?: DateLike;
  orderNo?: string | null;
  supplierName?: string | null;
  quantity?: NumericLike;
  price?: NumericLike;
  amount?: NumericLike;
};

// 采购报表保留原仪表盘接口的注册位置和处理顺序。
export const registerDashboardPurchaseReportRoutes = (router: Router): void => {
  router.get(
    '/purchase-report',
    authMiddleware,
    requirePurchaseReportView,
    [
      query('startDate').optional().isISO8601().withMessage('开始日期格式无效'),
      query('endDate').optional().isISO8601().withMessage('结束日期格式无效'),
      query('supplierId').optional().isInt().withMessage('供应商ID必须是整数'),
      query('productId').optional().isInt().withMessage('商品ID必须是整数'),
    ],
    validateRequest,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { startDate, endDate, supplierId, productId } = req.query;

        // 严格解析供应商 ID。
        const supplierIdParams = supplierId ? Number(supplierId) : null;
        const hasSupplierFilter =
          supplierIdParams !== null && !isNaN(supplierIdParams) && supplierIdParams > 0;
        const productIdParams = productId ? Number(productId) : null;
        const hasProductFilter =
          productIdParams !== null && !isNaN(productIdParams) && productIdParams > 0;

        const sqliteScope = getBoundStandaloneSqliteSequelize()
          ? sqlitePurchaseReportScope({
              startDate,
              endDate,
              supplierId: hasSupplierFilter ? supplierIdParams : null,
              productId: hasProductFilter ? productIdParams : null,
            })
          : null;
        const sqliteReport = sqliteScope
          ? await readStandaloneSqlitePurchaseReport(sqliteScope)
          : null;
        const money = sqliteReport
          ? (value: NumericLike) => new ExactDecimal(value ?? 0)
          : toMoneyDecimal;
        const moneyZero = () => (sqliteReport ? new ExactDecimal(0) : new Decimal(0));

        // 默认近30天
        const start = sqliteScope
          ? new Date(sqliteScope.from)
          : startDate
            ? new Date(startDate as string)
            : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const end = sqliteScope
          ? new Date(sqliteScope.until)
          : endDate
            ? new Date((endDate as string) + 'T23:59:59')
            : new Date();

        console.log('Purchase Report Request:', {
          start: start.toISOString(),
          end: end.toISOString(),
          supplierId,
          productId,
          hasSupplierFilter,
          supplierIdParams,
          hasProductFilter,
          productIdParams,
        });

        // 准备日期范围查询参数。
        const replacements: DateRangeReplacements = { start, end };
        const includedStatusSql = PURCHASE_REPORT_INCLUDED_STATUSES.map(
          (status) => `'${status}'`,
        ).join(', ');
        // 供应商 ID 已严格验证为正数，沿用直接插入查询的方式以避免绑定异常。
        let itemFilters = '';
        if (hasSupplierFilter) {
          itemFilters += ` AND pi.supplier_id = ${supplierIdParams} `;
        }
        if (hasProductFilter) {
          itemFilters += ` AND pi.product_id = ${productIdParams} `;
        }

        // 按订单及实际供应商返回行集，避免 GROUP_CONCAT 截断订单 ID。
        // 商品筛选只影响选中金额；分摊分母保留该供应商的整单原始明细金额。
        const selectedItemCondition = hasProductFilter
          ? `pi.product_id = ${productIdParams}`
          : '1 = 1';
        const paymentRows =
          sqliteReport?.paymentRows ??
          (await sequelize.query<{
            orderId: number;
            supplierId: number;
            totalAmount: NumericLike;
            selectedAmount: NumericLike;
            baseAmount: NumericLike;
          }>(
            `
        SELECT pi.order_id AS orderId,
               COALESCE(pi.supplier_id, po.supplier_id) AS supplierId,
               SUM(CASE WHEN ${selectedItemCondition}
                   THEN GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price ELSE 0 END) AS totalAmount,
               SUM(CASE WHEN ${selectedItemCondition} THEN pi.amount ELSE 0 END) AS selectedAmount,
               SUM(pi.amount) AS baseAmount
        FROM purchase_items pi
        JOIN purchase_orders po ON pi.order_id = po.id
        WHERE po.status IN (${includedStatusSql})
          AND po.created_at BETWEEN :start AND :end
          ${hasSupplierFilter ? `AND COALESCE(pi.supplier_id, po.supplier_id) = ${supplierIdParams}` : ''}
        GROUP BY pi.order_id, COALESCE(pi.supplier_id, po.supplier_id)
        HAVING SUM(CASE WHEN ${selectedItemCondition} THEN 1 ELSE 0 END) > 0
      `,
            { replacements: { ...replacements }, type: QueryTypes.SELECT },
          ));
        const relevantOrderIds = new Set(paymentRows.map((row) => Number(row.orderId)));
        const totalAmount = paymentRows
          .reduce((total, row) => total.plus(money(row.totalAmount)), moneyZero())
          .toDecimalPlaces(2)
          .toNumber();
        const orderCount = relevantOrderIds.size;
        const accountReport =
          orderCount > 0
            ? await financeAccountBalanceService.getSupplierBalances(
                hasSupplierFilter ? { targetId: supplierIdParams as number } : {},
              )
            : null;
        const relevantAccounts = accountReport?.list ?? [];
        const paymentScope = new Map(
          paymentRows.map((row) => [`${row.supplierId}:${row.orderId}`, row]),
        );
        let allocatedPayment = moneyZero();
        for (const account of relevantAccounts) {
          for (const order of account.orders) {
            const scope = paymentScope.get(`${account.id}:${order.id}`);
            if (!scope) continue;
            const netPayment = money(order.boundCash)
              .minus(order.explicitRefunds)
              .plus(order.legacyAllocated);
            const baseAmount = money(scope.baseAmount);
            const share = hasProductFilter
              ? baseAmount.gt(0)
                ? money(scope.selectedAmount).div(baseAmount)
                : new Decimal(0)
              : new Decimal(1);
            allocatedPayment = allocatedPayment.plus(netPayment.mul(share));
          }
        }
        const paidAmount = allocatedPayment.toDecimalPlaces(2).toNumber();
        const paymentAnomalies = relevantAccounts
          .filter((account) => account.frozen)
          .flatMap((account) =>
            account.anomalies.map((message) => ({
              supplierId: account.id,
              supplierName: account.name,
              message,
            })),
          );
        const avgOrderAmount = orderCount > 0 ? totalAmount / orderCount : 0;

        // 2. 计算采购趋势。
        let trendSql = `
        SELECT 
          DATE(po.created_at) as date,
          s.name as supplierName,
          SUM(GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price) as amount
        FROM purchase_items pi
        JOIN purchase_orders po ON pi.order_id = po.id
        JOIN suppliers s ON pi.supplier_id = s.id
        WHERE po.status IN (${includedStatusSql}) 
          AND po.created_at BETWEEN :start AND :end
      `;

        trendSql += itemFilters;

        trendSql += `
        GROUP BY DATE(po.created_at), s.name
        ORDER BY date ASC
      `;

        const trendQueryResult =
          sqliteReport?.trend ??
          (await sequelize.query<DashboardTrendRow>(trendSql, {
            replacements: { ...replacements },
            type: QueryTypes.SELECT,
          }));
        const trend = trendQueryResult.map((item) => ({
          date: toIsoDate(item.date),
          supplierName: item.supplierName || '未知供应商',
          amount: toNumber(item.amount),
        }));

        // 3. 采购商品排行。
        let productSql = `
        SELECT 
          p.id as product_id,
          p.name, 
          SUM(GREATEST(pi.quantity - pi.returned_qty, 0)) as total_qty,
          SUM(GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price) as total_amount
        FROM purchase_items pi
        JOIN products p ON pi.product_id = p.id
        JOIN purchase_orders po ON pi.order_id = po.id
        WHERE po.status IN (${includedStatusSql}) 
          AND po.created_at BETWEEN :start AND :end
      `;

        productSql += itemFilters;

        productSql += `
        GROUP BY p.id, p.name
        ORDER BY total_amount DESC
        LIMIT 10
      `;

        const topProductsResult =
          sqliteReport?.topProducts ??
          (await sequelize.query<DashboardTopProductRow>(productSql, {
            replacements: { ...replacements },
            type: QueryTypes.SELECT,
          }));
        const topProductsRows = topProductsResult;

        // 4. 供应商排行。
        let supplierSql = `
        SELECT 
          s.name, 
          SUM(GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price) as total_amount,
          COUNT(DISTINCT pi.order_id) as order_count
        FROM purchase_items pi
        JOIN purchase_orders po ON pi.order_id = po.id
        JOIN suppliers s ON pi.supplier_id = s.id
        WHERE po.status IN (${includedStatusSql}) 
          AND po.created_at BETWEEN :start AND :end
      `;

        supplierSql += itemFilters;

        supplierSql += `
        GROUP BY s.id, s.name
        ORDER BY total_amount DESC
        LIMIT 10
      `;

        const topSuppliersResult =
          sqliteReport?.topSuppliers ??
          (await sequelize.query(supplierSql, {
            replacements: { ...replacements },
            type: QueryTypes.SELECT,
          }));

        // 5. 商品趋势（单个商品）
        let productPriceTrend: Array<{
          date: string;
          avgPrice: number;
          minPrice: number;
          maxPrice: number;
        }> = [];
        let productQuantityTrend: Array<{
          date: string;
          quantity: number;
          amount: number;
        }> = [];
        let productSupplierAnalysis: {
          productId: number;
          productName: string;
          totalQuantity: number;
          supplierBreakdown: Array<{
            supplierName: string;
            totalQty: number;
            ratioPct: number;
            weightedAvgPrice: number;
            minPrice: number;
            maxPrice: number;
            purchaseTimes: number;
          }>;
          purchaseRecords: Array<{
            date: string;
            orderNo: string;
            supplierName: string;
            quantity: number;
            price: number;
            amount: number;
          }>;
          priceComparison: {
            minPrice: number;
            maxPrice: number;
            spread: number;
            isDifferent: boolean;
          };
        } | null = null;
        let selectedProduct: { id: number; name: string } | null = null;
        let trendProductId: number | null = null;

        if (hasProductFilter) {
          trendProductId = productIdParams;
        } else if (topProductsRows.length > 0) {
          trendProductId = Number(topProductsRows[0].product_id);
          selectedProduct = {
            id: trendProductId,
            name: String(topProductsRows[0].name || '未知商品'),
          };
        }

        if (trendProductId) {
          if (sqliteReport) {
            selectedProduct = sqliteReport.selectedProduct;
          } else if (hasProductFilter) {
            const selected = await Product.findByPk(trendProductId, {
              attributes: ['id', 'name'],
            });
            selectedProduct = selected ? { id: selected.id, name: selected.name } : null;
          }

          let productTrendSql = `
          SELECT
            DATE(po.created_at) as date,
            SUM(GREATEST(pi.quantity - pi.returned_qty, 0)) as quantity,
            SUM(GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price) as amount,
            MIN(pi.price) as min_price,
            MAX(pi.price) as max_price,
            CASE
              WHEN SUM(GREATEST(pi.quantity - pi.returned_qty, 0)) > 0
                THEN SUM(GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price)
                  / SUM(GREATEST(pi.quantity - pi.returned_qty, 0))
              ELSE 0
            END as avg_price
          FROM purchase_items pi
          JOIN purchase_orders po ON pi.order_id = po.id
          WHERE po.status IN (${includedStatusSql})
            AND po.created_at BETWEEN :start AND :end
        `;

          if (hasSupplierFilter) {
            productTrendSql += ` AND pi.supplier_id = ${supplierIdParams} `;
          }
          productTrendSql += ` AND pi.product_id = ${trendProductId} `;
          productTrendSql += `
          GROUP BY DATE(po.created_at)
          ORDER BY date ASC
        `;

          const productTrendResult =
            sqliteReport?.productTrendRows ??
            (await sequelize.query<DashboardProductTrendRow>(productTrendSql, {
              replacements: { ...replacements },
              type: QueryTypes.SELECT,
            }));

          const productTrendRows = productTrendResult;
          productPriceTrend = productTrendRows.map((item) => ({
            date: toIsoDate(item.date),
            avgPrice: toNumber(item.avg_price),
            minPrice: toNumber(item.min_price),
            maxPrice: toNumber(item.max_price),
          }));
          productQuantityTrend = productTrendRows.map((item) => ({
            date: toIsoDate(item.date),
            quantity: toNumber(item.quantity),
            amount: toNumber(item.amount),
          }));

          let supplierBreakdownSql = `
          SELECT
            s.name as supplierName,
            SUM(GREATEST(pi.quantity - pi.returned_qty, 0)) as total_qty,
            CASE
              WHEN SUM(GREATEST(pi.quantity - pi.returned_qty, 0)) > 0
                THEN SUM(GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price)
                  / SUM(GREATEST(pi.quantity - pi.returned_qty, 0))
              ELSE 0
            END as weighted_avg_price,
            MIN(pi.price) as min_price,
            MAX(pi.price) as max_price,
            COUNT(DISTINCT pi.order_id) as purchase_times
          FROM purchase_items pi
          JOIN purchase_orders po ON pi.order_id = po.id
          JOIN suppliers s ON pi.supplier_id = s.id
          WHERE po.status IN (${includedStatusSql})
            AND po.created_at BETWEEN :start AND :end
            AND pi.product_id = ${trendProductId}
        `;
          if (hasSupplierFilter) {
            supplierBreakdownSql += ` AND pi.supplier_id = ${supplierIdParams} `;
          }
          supplierBreakdownSql += `
          GROUP BY s.id, s.name
          ORDER BY total_qty DESC
        `;

          const supplierBreakdownResult =
            sqliteReport?.supplierBreakdownRows ??
            (await sequelize.query<SupplierBreakdownQueryRow>(supplierBreakdownSql, {
              replacements: { ...replacements },
              type: QueryTypes.SELECT,
            }));

          let purchaseRecordsSql = `
          SELECT
            DATE(po.created_at) as date,
            po.order_no as orderNo,
            s.name as supplierName,
            GREATEST(pi.quantity - pi.returned_qty, 0) as quantity,
            pi.price as price,
            GREATEST(pi.quantity - pi.returned_qty, 0) * pi.price as amount
          FROM purchase_items pi
          JOIN purchase_orders po ON pi.order_id = po.id
          JOIN suppliers s ON pi.supplier_id = s.id
          WHERE po.status IN (${includedStatusSql})
            AND po.created_at BETWEEN :start AND :end
            AND pi.product_id = ${trendProductId}
        `;
          if (hasSupplierFilter) {
            purchaseRecordsSql += ` AND pi.supplier_id = ${supplierIdParams} `;
          }
          purchaseRecordsSql += `
          ORDER BY po.created_at DESC, pi.id DESC
          LIMIT 500
        `;

          const purchaseRecordsResult =
            sqliteReport?.purchaseRecordsRows ??
            (await sequelize.query<DashboardPurchaseRecordRow>(purchaseRecordsSql, {
              replacements: { ...replacements },
              type: QueryTypes.SELECT,
            }));

          const supplierBreakdownRows = supplierBreakdownResult;
          const { totalQuantity, supplierBreakdown } =
            buildSupplierBreakdown(supplierBreakdownRows);

          const purchaseRecords = purchaseRecordsResult.map((item) => ({
            date: toIsoDate(item.date),
            orderNo: String(item.orderNo || ''),
            supplierName: String(item.supplierName || '未知供应商'),
            quantity: toNumber(item.quantity),
            price: toNumber(item.price),
            amount: toNumber(item.amount),
          }));

          const priceComparison = buildPriceComparison(purchaseRecords.map((item) => item.price));

          productSupplierAnalysis = {
            productId: trendProductId,
            productName: selectedProduct?.name || '未知商品',
            totalQuantity,
            supplierBreakdown,
            purchaseRecords,
            priceComparison,
          };
        }

        res.json({
          success: true,
          data: {
            stats: { totalAmount, orderCount, avgOrderAmount, paidAmount },
            trend,
            topProducts: topProductsRows,
            topSuppliers: topSuppliersResult,
            productPriceTrend,
            productQuantityTrend,
            selectedProduct,
            productSupplierAnalysis,
            paymentAnomalies,
          },
        });
      } catch (error) {
        logger.error('dashboard_purchase_report_failed', { error });
        next(error);
      }
    },
  );
};
