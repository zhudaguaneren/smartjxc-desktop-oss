import type { SalesReconciliationTransaction } from '../services/sales';

export const salesReconciliationTypeLabels: Record<SalesReconciliationTransaction['type'], string> = {
  sales_order: '销售应收', payment: '收款', sales_return: '销售退货', refund: '客户退款', adjustment: '应收调整',
};
