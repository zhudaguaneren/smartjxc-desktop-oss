import {
  guardSalesPurchaseLinkResetModelNames,
  isSalesPurchaseLinkResetRefusal,
} from '../../services/purchase/retiredPurchaseReferenceProbe';
import {
  guardOrderApprovalResetModelNames,
  isOrderApprovalResetRefusal,
} from '../../services/retiredOrderApprovalProbe';
import { NextFunction, Request, Response, Router } from 'express';
import crypto from 'node:crypto';
import { sequelize, User, Product, Supplier, Customer } from '../../models';
import {
  getResetModelNames,
  assertDataLifecycleCoverage,
} from '../../services/dataLifecycleRegistry';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { logger } from '../../utils/logger';
import { verifyAdminPassword } from './databaseRouteSupport';
import { runInTransaction } from '../../services/transactionService';
import { guardAdvanceDeliveryResetModelNames, isAdvanceDeliveryResetRefusal } from '../../services/retiredAdvanceDeliveryTableProbe';
import { guardComprehensiveOrderAndFundResetModelNames, isComprehensiveOrderAndFundResetRefusal } from '../../services/retiredComprehensiveOrderAndFundTableProbe';

export const registerDatabaseResetRoutes = (router: Router): void => {
  // ==================== 数据库重置 ====================

  // 重置业务数据（保留基础数据）
  router.post(
    '/reset/business',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        console.log('Processing reset business data request...');
        const { password } = req.body;
        const userId = req.user?.userId;

        // 验证管理员密码
        if (!userId || !(await verifyAdminPassword(userId, password))) {
          return res.status(403).json({ success: false, message: '密码验证失败' });
        }

        assertDataLifecycleCoverage(Object.keys(sequelize.models));
        await runInTransaction(async (transaction) => {
          const modelsAfterComprehensiveOrderAndFund = await guardComprehensiveOrderAndFundResetModelNames(
            getResetModelNames('business'),
            transaction,
          );
          const modelsAfterAdvanceDelivery = await guardAdvanceDeliveryResetModelNames(modelsAfterComprehensiveOrderAndFund, transaction);
          const modelsAfterApproval = await guardOrderApprovalResetModelNames(
            modelsAfterAdvanceDelivery,
            transaction,
          );
          const resetModels = await guardSalesPurchaseLinkResetModelNames(modelsAfterApproval, transaction);
          for (const name of resetModels) {
            await sequelize.models[name].destroy({ where: {}, transaction });
          }

          // 重置商品库存
          await Product.update({ stockQty: 0 }, { where: {}, transaction });

          // 重置客户和供应商余额
          await Customer.update({ balance: 0 }, { where: {}, transaction });
          await Supplier.update({ balance: 0 }, { where: {}, transaction });

          await User.update(
            { authEpoch: crypto.randomUUID() },
            { where: {}, transaction, hooks: false },
          );

          console.log('Successfully reset business data and balances.');
        });

        res.json({
          success: true,
          message: '业务数据已重置',
        });
      } catch (error) {
        if (
          isComprehensiveOrderAndFundResetRefusal(error) ||
          isAdvanceDeliveryResetRefusal(error) ||
          isOrderApprovalResetRefusal(error) ||
          isSalesPurchaseLinkResetRefusal(error)
        ) {
          return res.status(409).json({ success: false, code: error.code, message: error.message });
        }
        logger.error('business_data_reset_failed', { error });
        next(error);
      }
    },
  );
};
