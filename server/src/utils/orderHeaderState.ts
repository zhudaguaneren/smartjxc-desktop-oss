import { conflict } from './errors';

type OrderHeaderKind = 'sales' | 'purchase';
const canonicalSalesStates = new Set<string>([
  'draft',
  'in_progress',
  'completed',
  'partially_returned',
  'fully_returned',
  'cancelled',
]);
const canonicalPurchaseStates = new Set<string>([
  'draft',
  'completed',
  'partially_returned',
  'fully_returned',
  'cancelled',
]);
const legacySalesStates = new Set<unknown>(['pending', 'pending_purchase']);

export const isLegacyOrderHeaderState = (kind: OrderHeaderKind, status: unknown): boolean =>
  kind === 'sales' ? legacySalesStates.has(status) : status === 'pending';

/** 只约束采购/销售订单头；送货和成本结算的 pending 不属于此合同。 */
export const assertCanonicalOrderHeaderState = (kind: OrderHeaderKind, status: unknown): void => {
  const allowed = kind === 'sales' ? canonicalSalesStates : canonicalPurchaseStates;
  if (typeof status !== 'string' || !allowed.has(status)) {
    throw conflict(
      `${kind === 'sales' ? '销售' : '采购'}单含已退役或无效的状态，请完成数据迁移后重试`,
      'RETIRED_ORDER_HEADER_STATE',
    );
  }
};
