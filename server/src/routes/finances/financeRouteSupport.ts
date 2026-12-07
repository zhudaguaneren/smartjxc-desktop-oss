import {
  Customer,
  Supplier,
  PurchaseOrder,
  SalesOrder,
  PurchaseItem,
  SalesItem,
  Product,
} from '../../models';
import { Op, type Transaction } from 'sequelize';
import Decimal from 'decimal.js';
import { isCustomerFundSalesOrder } from '../../../../shared/constants/sales-order-types.runtime.js';
import {
  resolveSalesItemConfirmedCost,
  resolveSalesItemRemainingCostAmount,
} from '../../services/salesCostLookupService';

const noLiveLinkedCosts = new Map<string, number>();
export const MONEY_EPSILON = 0.01;

export const parsePositiveInt = (value: string): number | null => {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
};

export type QueryWhere = Record<string | symbol, unknown>;

export type SalesFinanceItem = SalesItem & {
  returnedQty?: number | null;
  snapshot_cost_price?: number | null;
  product?: Product | null;
};

export type SalesFinanceOrder = SalesOrder & {
  customer?: Customer | null;
  items?: SalesFinanceItem[];
  returnedAmount?: number | null;
  dueDate?: string | null;
};

export type PurchaseFinanceItem = PurchaseItem & {
  supplierId?: number | null;
  returnedQty?: number | null;
  price?: number | null;
  amount?: number | null;
};

export type PurchaseFinanceOrder = PurchaseOrder & {
  items?: PurchaseFinanceItem[];
  purchaseSupplier?: Supplier | null;
  returnedAmount?: number | null;
  dueDate?: string | null;
};

export type SalesItemCostSource =
  | 'snapshot'
  | 'linked_purchase'
  | 'product_cost'
  | 'advance_delivery'
  | 'missing';

export type SalesOrderProfitItemMetrics = {
  id: number;
  productId: number;
  productCode: string;
  productName: string;
  productSpec: string;
  unit: string;
  salePrice: Decimal;
  originalQuantity: number;
  returnedQuantity: number;
  effectiveQuantity: number;
  salesAmount: Decimal;
  costUnitPrice: Decimal | null;
  costAmount: Decimal;
  grossProfit: Decimal;
  allocatedExtraCost: Decimal;
  netProfit: Decimal;
  profitRate: Decimal;
  costSource: SalesItemCostSource;
  costMissing: boolean;
};

export type SalesOrderProfitMetrics = {
  originalSalesAmount: Decimal;
  returnedAmount: Decimal;
  effectiveSalesAmount: Decimal;
  totalCost: Decimal;
  businessFee: Decimal;
  taxCost: Decimal;
  transportationCost: Decimal;
  extraCosts: Decimal;
  grossProfit: Decimal;
  profitRate: Decimal;
  hasMissingCost: boolean;
  missingCostItemCount: number;
  costStatus: 'pending' | 'partial' | 'complete';
  items: SalesOrderProfitItemMetrics[];
};

export const getSalesItems = (order: SalesFinanceOrder): SalesFinanceItem[] =>
  Array.isArray(order.items) ? order.items : [];

export const getPurchaseItems = (order: PurchaseFinanceOrder): PurchaseFinanceItem[] =>
  Array.isArray(order.items) ? order.items : [];

export const resolvePurchaseDueDateFromSupplierTerms = (
  order: {
    createdAt?: Date | string | null;
    dueDate?: string | null;
  },
  paymentTerms: unknown,
): string | null => {
  const termsDays = Number(paymentTerms);
  const hasValidTermsDays = Number.isFinite(termsDays) && termsDays >= 0;
  const fallbackDueDate =
    typeof order.dueDate === 'string' && order.dueDate.trim() ? order.dueDate : null;

  if (!hasValidTermsDays) {
    return fallbackDueDate;
  }

  const createdAtDate = order.createdAt ? new Date(order.createdAt) : null;
  if (!createdAtDate || Number.isNaN(createdAtDate.getTime())) {
    return fallbackDueDate;
  }

  createdAtDate.setDate(createdAtDate.getDate() + termsDays);
  return createdAtDate.toISOString().split('T')[0];
};

const parseDateBoundary = (value: unknown, boundary: 'start' | 'end'): Date | null => {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const trimmedValue = value.trim();
  let normalizedValue = trimmedValue;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmedValue)) {
    normalizedValue = `${trimmedValue}T${boundary === 'start' ? '00:00:00.000' : '23:59:59.999'}`;
  } else if (/^\d{4}-\d{2}-\d{2}\s+\d/.test(trimmedValue) && !trimmedValue.includes('T')) {
    normalizedValue = trimmedValue.replace(' ', 'T');
  }

  const parsedDate = new Date(normalizedValue);
  return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
};

export const buildDateRangeWhere = (
  startDate: unknown,
  endDate: unknown,
): { createdAt?: QueryWhere; errorMessage?: string } => {
  if (!startDate && !endDate) {
    return {};
  }

  const createdAt: QueryWhere = {};
  const parsedStartDate = parseDateBoundary(startDate, 'start');
  const parsedEndDate = parseDateBoundary(endDate, 'end');

  if (startDate && !parsedStartDate) {
    return { errorMessage: '开始日期格式无效' };
  }
  if (endDate && !parsedEndDate) {
    return { errorMessage: '结束日期格式无效' };
  }

  if (parsedStartDate) createdAt[Op.gte] = parsedStartDate;
  if (parsedEndDate) createdAt[Op.lte] = parsedEndDate;

  return { createdAt };
};

const getSalesOrderExtraCosts = (order: SalesFinanceOrder): number =>
  (Number(order.businessFee) || 0) +
  (Number(order.taxCost) || 0) +
  (Number(order.transportationCost) || 0);

const toMoneyDecimal = (value: unknown): Decimal => new Decimal(Number(value) || 0);

export const formatMoney = (value: Decimal): string => value.toFixed(2);

const resolveSalesItemCost = (
  salesOrderId: number,
  item: SalesFinanceItem,
  linkedFallbackCostMap: Map<string, number>,
  needSplitDelivery: boolean,
): {
  unitCostPrice: Decimal | null;
  costSource: SalesItemCostSource;
  costMissing: boolean;
} => {
  const resolved = resolveSalesItemConfirmedCost(
    salesOrderId,
    item,
    linkedFallbackCostMap,
    needSplitDelivery,
  );
  return {
    unitCostPrice: resolved.unitCostPrice !== null ? new Decimal(resolved.unitCostPrice) : null,
    costSource: resolved.costSource,
    costMissing: resolved.unitCostPrice === null,
  };
};

export const buildSalesOrderProfitMetrics = (
  order: SalesFinanceOrder,
  linkedFallbackCostMap = noLiveLinkedCosts,
): SalesOrderProfitMetrics | null => {
  // 机动费额度与超额金融子单不是零成本商品销售，实际成本在机动费履约台账中。
  if (isCustomerFundSalesOrder(order.orderType)) return null;
  const salesOrderId = Number(order.id);
  if (!Number.isInteger(salesOrderId)) {
    return null;
  }

  const isAdvanceSettlement = order.orderType === 'advance_settlement';
  const advanceSettlementCostComplete =
    isAdvanceSettlement && order.settlementCostStatus === 'complete';
  const items = getSalesItems(order).map<SalesOrderProfitItemMetrics>((item) => {
    const originalQuantity = Number(item.quantity) || 0;
    const returnedQuantity = Number(item.returnedQty || 0);
    const effectiveQuantity = Math.max(0, originalQuantity - returnedQuantity);
    const salePrice = toMoneyDecimal(item.price);
    const salesAmount = salePrice.mul(effectiveQuantity);
    const resolvedCost = isAdvanceSettlement
      ? {
          unitCostPrice: null,
          costSource: 'advance_delivery' as const,
          costMissing: !advanceSettlementCostComplete,
        }
      : resolveSalesItemCost(
          salesOrderId,
          item,
          linkedFallbackCostMap,
          Boolean(order.needSplitDelivery),
        );
    const costUnitPrice = resolvedCost.unitCostPrice;
    const remainingCostAmount = isAdvanceSettlement
      ? null
      : resolveSalesItemRemainingCostAmount(
          salesOrderId,
          item,
          linkedFallbackCostMap,
          Boolean(order.needSplitDelivery),
        );
    const costAmount = new Decimal(remainingCostAmount === null ? 0 : remainingCostAmount);
    const grossProfit = salesAmount.minus(costAmount);

    return {
      id: Number(item.id) || Number(item.productId) || 0,
      productId: Number(item.productId) || 0,
      productCode: item.snapshot_product_code || item.product?.code || '-',
      productName: item.snapshot_product_name || item.product?.name || '-',
      productSpec: item.snapshot_product_spec || item.product?.spec || '-',
      unit: item.snapshot_product_unit || item.product?.unit || '-',
      salePrice,
      originalQuantity,
      returnedQuantity,
      effectiveQuantity,
      salesAmount,
      costUnitPrice,
      costAmount,
      grossProfit,
      allocatedExtraCost: new Decimal(0),
      netProfit: grossProfit,
      profitRate: new Decimal(0),
      costSource: resolvedCost.costSource,
      costMissing: resolvedCost.costMissing && (isAdvanceSettlement || effectiveQuantity > 0),
    };
  });

  const extraCosts = new Decimal(getSalesOrderExtraCosts(order));
  const effectiveItems = items.filter((item) => item.effectiveQuantity > 0);
  const salesAmountDenominator = effectiveItems.reduce(
    (sum, item) => sum.plus(item.salesAmount),
    new Decimal(0),
  );

  if (isAdvanceSettlement) {
    const settlementCost = toMoneyDecimal(order.settlementCostAmount);
    let allocatedSettlementCost = new Decimal(0);

    effectiveItems.forEach((item, index) => {
      const isLastItem = index === effectiveItems.length - 1;
      const itemCost =
        salesAmountDenominator.gt(0) && !isLastItem
          ? item.salesAmount
              .div(salesAmountDenominator)
              .mul(settlementCost)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          : settlementCost.minus(allocatedSettlementCost);
      allocatedSettlementCost = allocatedSettlementCost.plus(itemCost);
      item.costAmount = itemCost;
      item.costUnitPrice = item.effectiveQuantity > 0 ? itemCost.div(item.effectiveQuantity) : null;
      item.grossProfit = item.salesAmount.minus(itemCost);
      item.netProfit = item.grossProfit;
      item.costSource = 'advance_delivery';
      item.costMissing = !advanceSettlementCostComplete;
    });
  }

  let allocatedExtraCost = new Decimal(0);
  effectiveItems.forEach((item, index) => {
    const isLastItem = index === effectiveItems.length - 1;
    let currentAllocatedCost = new Decimal(0);

    if (extraCosts.gt(0)) {
      if (salesAmountDenominator.gt(0) && !isLastItem) {
        currentAllocatedCost = item.salesAmount
          .div(salesAmountDenominator)
          .mul(extraCosts)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      } else if (salesAmountDenominator.gt(0) && isLastItem) {
        currentAllocatedCost = extraCosts.minus(allocatedExtraCost);
      } else if (isLastItem) {
        currentAllocatedCost = extraCosts;
      }
    }

    allocatedExtraCost = allocatedExtraCost.plus(currentAllocatedCost);
    item.allocatedExtraCost = currentAllocatedCost;
    item.netProfit = item.grossProfit.minus(currentAllocatedCost);
    item.profitRate = item.salesAmount.gt(0)
      ? item.netProfit.div(item.salesAmount).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0);
  });

  const originalSalesAmount = toMoneyDecimal(order.totalAmount);
  const returnedAmount = toMoneyDecimal(order.returnedAmount);
  const effectiveSalesAmount = originalSalesAmount.minus(returnedAmount);
  const totalCost = items.reduce((sum, item) => sum.plus(item.costAmount), new Decimal(0));
  const businessFee = toMoneyDecimal(order.businessFee);
  const taxCost = toMoneyDecimal(order.taxCost);
  const transportationCost = toMoneyDecimal(order.transportationCost);
  const grossProfit = effectiveSalesAmount.minus(totalCost).minus(extraCosts);
  const profitRate = effectiveSalesAmount.gt(0)
    ? grossProfit.div(effectiveSalesAmount).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : new Decimal(0);

  return {
    originalSalesAmount,
    returnedAmount,
    effectiveSalesAmount,
    totalCost,
    businessFee,
    taxCost,
    transportationCost,
    extraCosts,
    grossProfit,
    profitRate,
    hasMissingCost: items.some((item) => item.costMissing),
    missingCostItemCount: items.filter((item) => item.costMissing).length,
    costStatus:
      isAdvanceSettlement && !advanceSettlementCostComplete
        ? order.settlementCostStatus === 'partial'
          ? 'partial'
          : 'pending'
        : items.some((item) => item.costMissing)
          ? items.some((item) => !item.costMissing && item.effectiveQuantity > 0)
            ? 'partial'
            : 'pending'
          : 'complete',
    items,
  };
};

export const calculateSalesOrderProfitMetricsMap = async (
  orders: SalesFinanceOrder[],
  _transaction?: Transaction,
) => {
  // 汇总路由已在同一事务读取销售头和明细，计算只使用这些行中的成本证据。
  const metricsByOrderId = new Map<
    number,
    {
      originalSalesAmount: number;
      returnedAmount: number;
      effectiveSalesAmount: number;
      totalCost: number;
      businessFee: number;
      taxCost: number;
      transportationCost: number;
      extraCosts: number;
      grossProfit: number;
      profitRate: number;
      hasMissingCost: boolean;
      missingCostItemCount: number;
      costStatus: 'pending' | 'partial' | 'complete';
    }
  >();

  orders.forEach((order) => {
    const salesOrderId = Number(order.id);
    if (!Number.isInteger(salesOrderId)) {
      return;
    }

    const metrics = buildSalesOrderProfitMetrics(order);
    if (!metrics) {
      return;
    }

    metricsByOrderId.set(salesOrderId, {
      originalSalesAmount: metrics.originalSalesAmount.toNumber(),
      returnedAmount: metrics.returnedAmount.toNumber(),
      effectiveSalesAmount: metrics.effectiveSalesAmount.toNumber(),
      totalCost: metrics.totalCost.toNumber(),
      businessFee: metrics.businessFee.toNumber(),
      taxCost: metrics.taxCost.toNumber(),
      transportationCost: metrics.transportationCost.toNumber(),
      extraCosts: metrics.extraCosts.toNumber(),
      grossProfit: metrics.grossProfit.toNumber(),
      profitRate: metrics.profitRate.toNumber(),
      hasMissingCost: metrics.hasMissingCost,
      missingCostItemCount: metrics.missingCostItemCount,
      costStatus: metrics.costStatus,
    });
  });

  return metricsByOrderId;
};
