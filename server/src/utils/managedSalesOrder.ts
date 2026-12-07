import { assertCanonicalOrderHeaderState } from './orderHeaderState';
import { isCustomerFundSalesOrder } from '../../../shared/constants/sales-order-types.runtime.js';
import { badRequest } from './errors';

type ManagedSalesOrder = {
  orderType?: string | null;
  comprehensiveOrderId?: number | null;
  status?: unknown;
};

export const isRetiredSettlementSalesOrder = (order: ManagedSalesOrder): boolean =>
  order.orderType === 'advance_settlement' && !order.comprehensiveOrderId;

export const assertStandaloneSalesMutation = (
  order: ManagedSalesOrder,
  action: string,
  allowComprehensiveDelivery = false,
): void => {
  if (isCustomerFundSalesOrder(order.orderType)) {
    throw badRequest(`机动费金融子单不能单独${action}，请在机动费台账处理`);
  }
  if (isRetiredSettlementSalesOrder(order)) {
    throw badRequest('独立抵账销售已停用，请使用综合订单');
  }
  if (
    order.comprehensiveOrderId &&
    !(allowComprehensiveDelivery && order.orderType === 'standard')
  ) {
    throw badRequest(`该单属于综合订单，不能单独${action}，请在综合订单中处理`);
  }
  assertCanonicalOrderHeaderState('sales', order.status);
};
