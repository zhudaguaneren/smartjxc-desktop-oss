type SalesOrderStatusType =
  | 'draft'
  | 'in_progress'
  | 'completed'
  | 'partially_returned'
  | 'fully_returned'
  | 'cancelled';

const CONFIRMABLE_SALES_ORDER_STATUSES = ['draft'] as const;
const CANCELLABLE_SALES_ORDER_STATUSES = ['draft'] as const;
const RETURNABLE_SALES_ORDER_STATUSES = ['completed', 'in_progress', 'partially_returned'] as const;
const RECEIVABLE_SALES_ORDER_STATUSES = ['in_progress', 'completed', 'partially_returned'] as const;
const SALES_HISTORY_STATUSES = [
  'in_progress',
  'completed',
  'partially_returned',
  'fully_returned',
] as const;

type ReceivableSalesOrderStatus = (typeof RECEIVABLE_SALES_ORDER_STATUSES)[number];
type SalesHistoryStatus = (typeof SALES_HISTORY_STATUSES)[number];

const includesStatus = <T extends readonly string[]>(statuses: T, status: string): boolean =>
  statuses.includes(status as T[number]);

export const assertSalesOrderIsDraft = (status: SalesOrderStatusType | string): void => {
  if (status !== 'draft') {
    throw new Error('Order status must be draft');
  }
};

export const assertCanConfirmSalesOrder = (status: SalesOrderStatusType | string): void => {
  if (!includesStatus(CONFIRMABLE_SALES_ORDER_STATUSES, status)) {
    throw new Error('Order status must be draft to confirm');
  }
};

export const resolveConfirmedSalesOrderStatus = (
  needSplitDelivery = false,
): SalesOrderStatusType => (needSplitDelivery ? 'in_progress' : 'completed');

export const assertCanCancelSalesOrder = (status: SalesOrderStatusType | string): void => {
  if (!includesStatus(CANCELLABLE_SALES_ORDER_STATUSES, status)) {
    throw new Error('Order cannot be cancelled after outbound or terminal status');
  }
};

export const assertCanReturnSalesOrder = (
  status: SalesOrderStatusType | string,
  needSplitDelivery = false,
): void => {
  if (!includesStatus(RETURNABLE_SALES_ORDER_STATUSES, status)) {
    throw new Error('Order cannot be returned in current status');
  }

  if (needSplitDelivery && status === 'in_progress') {
    throw new Error('Split delivery orders cannot be returned before delivery completion');
  }
};

export const resolveReturnedSalesOrderStatus = (
  totalQuantity: number,
  returnedQuantity: number,
): SalesOrderStatusType =>
  returnedQuantity >= totalQuantity ? 'fully_returned' : 'partially_returned';

export const isReceivableSalesStatus = (status: SalesOrderStatusType | string): boolean =>
  includesStatus(RECEIVABLE_SALES_ORDER_STATUSES, status);

export const isSalesHistoryStatus = (status: SalesOrderStatusType | string): boolean =>
  includesStatus(SALES_HISTORY_STATUSES, status);

export const getReceivableSalesStatuses = (): ReceivableSalesOrderStatus[] => [
  ...RECEIVABLE_SALES_ORDER_STATUSES,
];

export const getSalesHistoryStatuses = (): SalesHistoryStatus[] => [...SALES_HISTORY_STATUSES];

export const calcDueDate = (
  completedDate: Date,
  creditPeriod: number | null | undefined = 30,
): string => {
  // 0 天表示现结；只有未配置账期时才使用默认的 30 天。
  const creditDays = creditPeriod !== null && creditPeriod !== undefined ? creditPeriod : 30;
  const dueDate = new Date(completedDate);
  dueDate.setDate(dueDate.getDate() + creditDays);
  return dueDate.toISOString().split('T')[0];
};
