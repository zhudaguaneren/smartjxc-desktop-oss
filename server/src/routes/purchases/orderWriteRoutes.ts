import Decimal from 'decimal.js';
import { normalizePurchaseFees } from '../../utils/purchaseFees';
import { calculateLineTotal, normalizeUnitPrice, sumMoney } from '../../utils/financeCalculation';
import { NextFunction, Request, Response, Router } from 'express';

import { PurchaseItem, PurchaseOrder } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { generatePurchaseOrderNo } from '../../services/purchase/purchaseOrderNumber';
import {
  ensureSingleSupplierPurchaseItems,
  lockPurchaseCreateResources,
} from '../../services/purchase/purchaseSupplierBindingService';
import { logAction, logActionStrict } from '../../utils/logger';
import { lockTransactionResources } from '../../utils/transactionLockOrder';
import { CreatePurchaseBody } from './shared';
import { ApiError, badRequest } from '../../utils/errors';
import { runInTransaction } from '../../services/transactionService';
import {
  claimMutationRequest,
  completeMutationRequest,
} from '../../services/mutationRequestIdempotency';
import type { PurchaseCreationMutationResult } from '../../services/mutationRequestRules';
import {
  beginLockedPurchaseStateMutation,
  isPurchaseStateMutationHttpError,
} from '../../services/purchase/purchaseStateMutationService';

const router = Router();

const validatePurchaseItems = (
  items: unknown,
): { ok: true; items: CreatePurchaseBody['items'] } | { ok: false; message: string } => {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, message: '请添加商品' };
  }

  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, message: '商品明细格式无效' };
    }

    const record = item as Record<string, unknown>;
    const productId = Number(record.productId);
    const quantity = Number(record.quantity);
    const price = Number(record.price);
    const purchaseItemId = record.purchaseItemId;

    if (!Number.isInteger(productId) || productId <= 0) {
      return { ok: false, message: '商品ID必须为正整数' };
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { ok: false, message: '商品数量必须大于0' };
    }
    if (!Number.isFinite(price) || price < 0) {
      return { ok: false, message: '商品价格不能小于0' };
    }
    if (
      purchaseItemId !== undefined &&
      (typeof purchaseItemId !== 'number' ||
        !Number.isSafeInteger(purchaseItemId) ||
        purchaseItemId <= 0)
    ) {
      return { ok: false, message: '采购明细ID必须为正整数' };
    }
  }

  return { ok: true, items: items as CreatePurchaseBody['items'] };
};

router.post(
  '/:id/cancel',
  authMiddleware,
  requirePermission('purchases:delete'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await runInTransaction(async (transaction) => {
        const locked = await beginLockedPurchaseStateMutation({
          transaction,
          orderId: Number(req.params.id),
          allowedStatuses: ['draft'],
          invalidStatusMessage: (order) =>
            order.status === 'cancelled'
              ? '采购单已作废'
              : '已完成或已退货的采购单不能作废，请使用退货功能处理',
        });
        const { order } = locked;
        order.status = 'cancelled';
        await order.save({ transaction });

        await logAction(
          req.user?.userId,
          req.user?.username,
          '订单管理',
          '作废采购单',
          `作废采购单 ${order.orderNo}`,
          req.ip,
          order.id.toString(),
          'success',
          transaction,
        );
      });
      res.json({ success: true, message: '作废成功' });
    } catch (error) {
      if (isPurchaseStateMutationHttpError(error)) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

router.put(
  '/:id',
  authMiddleware,
  requirePermission('purchases:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await runInTransaction(async (t) => {
        const { supplierId, items, remark, otherFees } = req.body;
        const normalizedSupplierId = Number(supplierId);

        if (!supplierId) {
          throw badRequest('请先选择采购供应商');
        }

        const itemValidation = validatePurchaseItems(items);
        if (!itemValidation.ok) {
          throw badRequest(itemValidation.message);
        }

        const normalizedItems = items.map((item: CreatePurchaseBody['items'][number]) => ({
          ...item,
          supplierId: normalizedSupplierId,
        }));
        const lockedMutation = await beginLockedPurchaseStateMutation({
          orderId: Number(req.params.id),
          allowedStatuses: ['draft'],
          invalidStatusMessage: () => '只有草稿状态的采购单可以修改',
          invalidStatusCode: 400,
          retiredReferenceRefusalMessage: '采购单含已退役的业务关联，无法修改',
          transaction: t,
        });
        const order = lockedMutation.order;
        let totalAmount = 0;
        let totalTaxAmount = 0;
        const safeOtherFees = normalizePurchaseFees(otherFees);

        for (const item of normalizedItems) {
          const quantity = Number(item.quantity) || 0;
          const price = normalizeUnitPrice(item.price);
          const taxRate = Number(item.taxRate) || 0;

          const lineTotal = new Decimal(calculateLineTotal(price, quantity));
          const amountExTax = lineTotal.dividedBy(
            new Decimal(1).plus(new Decimal(taxRate).dividedBy(100)),
          );
          const taxAmt = lineTotal.minus(amountExTax);

          totalTaxAmount += taxAmt.toNumber();
          totalAmount = sumMoney([totalAmount, lineTotal.toNumber()]);
        }

        totalAmount = sumMoney([totalAmount, safeOtherFees]);

        const tailLocks = await lockTransactionResources(
          {
            productIds: normalizedItems.map((item: CreatePurchaseBody['items'][number]) =>
              Number(item.productId),
            ),
            supplierIds: [normalizedSupplierId],
          },
          t,
        );
        const supplier = tailLocks.suppliers.find(
          (candidate) => candidate.id === normalizedSupplierId,
        );
        if (!supplier) {
          throw new Error('供应商不存在');
        }
        const lockedProductMap = new Map(
          tailLocks.products.map((product) => [Number(product.id), product]),
        );

        const { productMap } = await ensureSingleSupplierPurchaseItems({
          supplierId: normalizedSupplierId,
          items: normalizedItems,
          transaction: t,
          lockedProductMap,
        });

        await order.update(
          {
            supplierId,
            totalAmount,
            totalTaxAmount,
            otherFees: safeOtherFees,
            paymentTerms: req.body.paymentTerms,
            dueDate: req.body.dueDate || null,
            remark,
            snapshot_supplier_name: supplier.name,
            snapshot_supplier_contact: supplier.contact,
            snapshot_supplier_phone: supplier.phone,
            snapshot_supplier_address: supplier.address,
          },
          { transaction: t },
        );

        await PurchaseItem.destroy({ where: { orderId: order.id }, transaction: t });

        for (const item of normalizedItems) {
          const product = productMap.get(Number(item.productId));
          if (!product) {
            throw new Error(`商品ID ${item.productId} 不存在`);
          }

          const quantity = Number(item.quantity);
          const price = normalizeUnitPrice(item.price);
          const taxRate = Number(item.taxRate) || 0;

          const lineTotal = new Decimal(calculateLineTotal(price, quantity));
          const amountExTax = lineTotal.dividedBy(
            new Decimal(1).plus(new Decimal(taxRate).dividedBy(100)),
          );
          const taxAmt = lineTotal.minus(amountExTax);

          const values = {
            orderId: order.id,
            productId: item.productId,
            quantity,
            price,
            taxRate,
            taxAmount: taxAmt.toNumber(),
            supplierId,
            amount: lineTotal.toNumber(),
            snapshot_product_name: product.name,
            snapshot_product_code: product.code,
            snapshot_product_spec: product.spec,
            snapshot_product_unit: product.unit,
          };
          await PurchaseItem.create(values, { transaction: t });
        }

        await logActionStrict(
          t,
          req.user?.userId,
          req.user?.username,
          '订单管理',
          '修改采购单',
          `修改采购单 ${order.orderNo}`,
          req.ip,
          order.id.toString(),
        );
      });

      res.json({ success: true, message: '修改成功' });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      if (isPurchaseStateMutationHttpError(error)) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

router.post(
  '/',
  authMiddleware,
  requirePermission('purchases:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await runInTransaction(async (t) => {
        const { supplierId, items, remark, otherFees, paymentTerms, dueDate } =
          req.body as CreatePurchaseBody;

        if (Object.prototype.hasOwnProperty.call(req.body, 'salesOrderId')) {
          throw badRequest('普通采购不支持销售关联');
        }

        if (!supplierId) {
          throw badRequest('请先选择采购供应商');
        }

        const itemValidation = validatePurchaseItems(items);
        if (!itemValidation.ok) {
          throw badRequest(itemValidation.message);
        }

        const { request, replay } = await claimMutationRequest<PurchaseCreationMutationResult>(
          {
            action: 'purchase_create',
            // 创建前还没有单据 ID，摘要使用固定的正数作用域；首次请求体包含供应商。
            targetId: 1,
            operatorId: req.user?.userId,
            idempotencyKey: req.headers?.['idempotency-key'],
            payload: req.body,
          },
          t,
        );
        if (replay) return { replay };

        let totalAmount = 0;
        let totalTaxAmount = 0;
        const safeOtherFees = normalizePurchaseFees(otherFees);

        for (const item of items) {
          const quantity = Number(item.quantity) || 0;
          const price = normalizeUnitPrice(item.price);
          const taxRate = Number(item.taxRate) || 0;

          const lineTotal = new Decimal(calculateLineTotal(price, quantity));
          const amountExTax = lineTotal.dividedBy(
            new Decimal(1).plus(new Decimal(taxRate).dividedBy(100)),
          );
          const taxAmt = lineTotal.minus(amountExTax);

          totalTaxAmount += taxAmt.toNumber();
          totalAmount = sumMoney([totalAmount, lineTotal.toNumber()]);
        }

        totalAmount = sumMoney([totalAmount, safeOtherFees]);

        const createLocks = await lockPurchaseCreateResources({
          productIds: items.map((item) => Number(item.productId)),
          supplierIds: [Number(supplierId)],
          transaction: t,
        });
        const supplier = createLocks.supplierMap.get(Number(supplierId));
        if (!supplier) {
          throw new Error('供应商不存在');
        }

        const { productMap } = await ensureSingleSupplierPurchaseItems({
          supplierId: Number(supplierId),
          items,
          transaction: t,
          lockedProductMap: createLocks.productMap,
        });

        const order = await PurchaseOrder.create(
          {
            orderNo: await generatePurchaseOrderNo(t),
            supplierId,
            totalAmount,
            totalTaxAmount,
            otherFees: safeOtherFees,
            paymentTerms,
            dueDate:
              dueDate ||
              (() => {
                const date = new Date();
                date.setDate(date.getDate() + (supplier.paymentTerms || 0));
                return date.toISOString().split('T')[0];
              })(),
            status: 'draft',
            createdBy: req.user?.userId,
            remark,
            snapshot_supplier_name: supplier.name,
            snapshot_supplier_contact: supplier.contact,
            snapshot_supplier_phone: supplier.phone,
            snapshot_supplier_address: supplier.address,
          },
          { transaction: t },
        );

        for (const item of items) {
          const product = productMap.get(Number(item.productId));
          if (!product) {
            throw new Error(`商品ID ${item.productId} 不存在`);
          }

          const quantity = Number(item.quantity);
          const price = normalizeUnitPrice(item.price);
          const taxRate = Number(item.taxRate) || 0;
          const lineTotal = new Decimal(calculateLineTotal(price, quantity));
          const amountExTax = lineTotal.dividedBy(
            new Decimal(1).plus(new Decimal(taxRate).dividedBy(100)),
          );
          const taxAmt = lineTotal.minus(amountExTax);

          await PurchaseItem.create(
            {
              orderId: order.id,
              productId: item.productId,
              quantity,
              price,
              taxRate,
              taxAmount: taxAmt.toNumber(),
              supplierId,
              amount: lineTotal.toNumber(),
              snapshot_product_name: product.name,
              snapshot_product_code: product.code,
              snapshot_product_spec: product.spec,
              snapshot_product_unit: product.unit,
            },
            { transaction: t },
          );
        }

        await logActionStrict(
          t,
          req.user?.userId,
          req.user?.username,
          '订单管理',
          '创建采购单',
          `创建采购单 ${order.orderNo} (供应商: ${supplier.name})`,
          req.ip,
          order.id.toString(),
        );
        await completeMutationRequest(request, { orderId: order.id, orderNo: order.orderNo }, t);
        return { order };
      });

      let order = result.order;
      if (result.replay) {
        const { orderId, orderNo, deleted } = result.replay;
        // 先提交占键事务，再读取当前单据，避免与先锁单据的删除反向取锁。
        order = deleted ? undefined : ((await PurchaseOrder.findByPk(orderId)) ?? undefined);
        if (!order || order.orderNo !== orderNo || order.createdBy !== req.user?.userId) {
          throw new ApiError(410, '该请求对应的采购单已删除', 'PURCHASE_CREATE_ORDER_DELETED');
        }
        res.setHeader('Idempotency-Replayed', 'true');
      }
      res.json({ success: true, data: order, message: '创建成功' });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      if (isPurchaseStateMutationHttpError(error)) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      if (req.headers?.['idempotency-key'] !== undefined) {
        // 底层提交或回执读取失败都可能发生在写入后。保留原键用于恢复，错误不带 SQL 细节。
        return next(
          new ApiError(
            500,
            '采购草稿创建结果未确认',
            'PURCHASE_CREATE_OUTCOME_UNKNOWN',
            true,
            false,
          ),
        );
      }
      next(error);
    }
  },
);

export default router;
