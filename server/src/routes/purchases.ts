import { Router } from 'express';
import apiNotFound from '../middleware/apiNotFound';

import approvalRoutes from './purchases/approvalRoutes';
import linkRoutes from './purchases/linkRoutes';
import orderWriteRoutes from './purchases/orderWriteRoutes';
import queryRoutes from './purchases/queryRoutes';

const router = Router();

router.all('/sales-links/:salesOrderId', apiNotFound);

router.use('/', queryRoutes);
router.use('/', orderWriteRoutes);
router.use('/', approvalRoutes);
router.use('/', linkRoutes);

export default router;
