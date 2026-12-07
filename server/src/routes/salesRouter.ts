import apiNotFound from '../middleware/apiNotFound';
import { Router } from 'express';
import { registerSalesQueryRoutes } from './sales/queryRoutes';
import { registerSalesDetailRoutes } from './sales/detailRoutes';
import { registerSalesWriteRoutes } from './sales/writeRoutes';

const router = Router();

// 旧采销候选读取在认证前统一走正式404，避免落入普通/:id。
router.all('/pending-for-purchase', apiNotFound);

registerSalesQueryRoutes(router);
registerSalesWriteRoutes(router);
registerSalesDetailRoutes(router);

export default router;
