import { Router } from 'express';
import { registerFinanceBasicRoutes } from './finances/basicRoutes';
import { registerFinanceReceivablePayableRoutes } from './finances/receivablePayableRoutes';
import { registerFinanceReportRoutes } from './finances/reportRoutes';
import { registerFinanceProfitRoutes } from './finances/profitRoutes';
import { registerFinanceReconciliationRoutes } from './finances/reconciliationRoutes';

const router = Router();

registerFinanceBasicRoutes(router);
registerFinanceReceivablePayableRoutes(router);
registerFinanceReportRoutes(router);
registerFinanceProfitRoutes(router);
registerFinanceReconciliationRoutes(router);

export default router;
