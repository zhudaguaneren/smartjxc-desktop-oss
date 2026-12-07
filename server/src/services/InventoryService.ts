import { Transaction } from 'sequelize';
import Decimal from 'decimal.js';
import { Product, StockLog } from '../models';
import { StockLogType } from '../models/StockLog';
import sequelize from '../config/database';
import { badRequest } from '../utils/errors';
import {
  assertSufficientStock,
  buildStockDeduction,
  buildStockIncrease,
} from '../utils/inventoryCalculation';
import { lockProductsInTransactionOrder } from '../utils/transactionLockOrder';
import { stockAdjustmentBatchSequence } from './stockAdjustmentBatchSequence';
import { claimStockAdjustmentRequest } from './stockAdjustmentIdempotency';
import { hashStockAdjustment, type StockAdjustmentReceipt } from './stockAdjustmentRules';
import { rollbackTransactionSafely } from './transactionService';

type StockLogPayload = {
  productId: number;
  userId: number;
  type: StockLogType;
  quantity: number;
  beforeQty: number;
  afterQty: number;
  refType: string;
  refId: number;
  remark?: string;
  costPriceSnapshot?: string;
  amountSnapshot?: string;
};

type StockAdjustmentRecordType = 'profit' | 'loss' | 'damage';

type StockAdjustmentItem = {
  productId: number;
  adjustQty: number;
  reason?: string;
};

export type StockAdjustmentBatchInput = {
  items: unknown;
  type?: unknown;
  remark?: unknown;
  operatorId: number;
  idempotencyKey?: unknown;
};

export type StockAdjustmentBatchResult = StockAdjustmentReceipt & {
  replayed?: true;
};

type PlannedStockAdjustment = {
  item: StockAdjustmentItem;
  product: Product;
  beforeQty: number;
  afterQty: number;
};

const MAX_SIGNED_INTEGER = 2147483647;
const MIN_SIGNED_INTEGER = -2147483648;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStockAdjustmentRecordType = (value: unknown): value is StockAdjustmentRecordType =>
  value === 'profit' || value === 'loss' || value === 'damage';

const validateStockAdjustmentItems = (value: unknown): StockAdjustmentItem[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw badRequest('库存调整明细不能为空', 'INVALID_STOCK_ADJUSTMENT');
  }

  const productIds = new Set<number>();
  const items = value.map((rawItem, index) => {
    if (!isRecord(rawItem)) {
      throw badRequest(`第 ${index + 1} 项库存调整明细格式错误`, 'INVALID_STOCK_ADJUSTMENT');
    }

    const { productId, adjustQty, reason } = rawItem;
    if (
      typeof productId !== 'number' ||
      !Number.isSafeInteger(productId) ||
      productId <= 0 ||
      productId > MAX_SIGNED_INTEGER
    ) {
      throw badRequest(`第 ${index + 1} 项商品ID必须是正整数`, 'INVALID_STOCK_ADJUSTMENT');
    }
    if (
      typeof adjustQty !== 'number' ||
      !Number.isSafeInteger(adjustQty) ||
      adjustQty === 0 ||
      adjustQty < MIN_SIGNED_INTEGER ||
      adjustQty > MAX_SIGNED_INTEGER
    ) {
      throw badRequest(`第 ${index + 1} 项调整数量必须是非零整数`, 'INVALID_STOCK_ADJUSTMENT');
    }
    if (productIds.has(productId)) {
      throw badRequest(`商品 ${productId} 在调整明细中重复`, 'INVALID_STOCK_ADJUSTMENT');
    }
    productIds.add(productId);

    const item: StockAdjustmentItem = { productId, adjustQty };
    if (typeof reason === 'string') {
      item.reason = reason;
    }
    return item;
  });

  return items;
};

const buildStockLogPayload = (input: StockLogPayload): StockLogPayload => {
  const payload: StockLogPayload = {
    productId: input.productId,
    userId: input.userId,
    type: input.type,
    quantity: input.quantity,
    beforeQty: input.beforeQty,
    afterQty: input.afterQty,
    refType: input.refType,
    refId: input.refId,
  };

  if (input.remark !== undefined) {
    payload.remark = input.remark;
  }
  if (input.costPriceSnapshot !== undefined) payload.costPriceSnapshot = input.costPriceSnapshot;
  if (input.amountSnapshot !== undefined) payload.amountSnapshot = input.amountSnapshot;

  return payload;
};

export class InventoryService {
  async adjustStockBatch(input: StockAdjustmentBatchInput): Promise<StockAdjustmentBatchResult> {
    const validatedItems = validateStockAdjustmentItems(input.items);
    if (input.type !== undefined && !isStockAdjustmentRecordType(input.type)) {
      throw badRequest('库存调整类型无效', 'INVALID_STOCK_ADJUSTMENT');
    }
    const type = input.type ?? (validatedItems[0].adjustQty >= 0 ? 'profit' : 'loss');
    const items = [...validatedItems].sort((left, right) => left.productId - right.productId);
    const remark = typeof input.remark === 'string' ? input.remark : undefined;
    const transaction = await sequelize.transaction();

    try {
      const idempotency = await claimStockAdjustmentRequest(
        {
          operatorId: input.operatorId,
          idempotencyKey: input.idempotencyKey,
          requestHash: hashStockAdjustment({ type, remark, items }),
        },
        transaction,
      );
      if (idempotency.replay) {
        await transaction.commit();
        return { ...idempotency.replay, replayed: true };
      }
      const batchRefId = await stockAdjustmentBatchSequence.nextRefId(transaction);
      const plans: PlannedStockAdjustment[] = [];
      const lockedProducts = await lockProductsInTransactionOrder(
        items.map((item) => item.productId),
        transaction,
      );
      const productsById = new Map(lockedProducts.map((product) => [product.id, product]));

      for (const item of items) {
        const product = productsById.get(item.productId);
        if (!product) {
          throw badRequest(`商品不存在: ${item.productId}`, 'INVALID_STOCK_ADJUSTMENT');
        }

        const beforeQty = product.stockQty;
        const afterQty = beforeQty + item.adjustQty;
        if (afterQty < 0) {
          throw badRequest(`商品 ${product.name} 库存不足`, 'INSUFFICIENT_STOCK');
        }
        if (!Number.isSafeInteger(afterQty) || afterQty > MAX_SIGNED_INTEGER) {
          throw badRequest(
            `商品 ${product.name} 调整后库存超出允许范围`,
            'INVALID_STOCK_ADJUSTMENT',
          );
        }

        plans.push({ item, product, beforeQty, afterQty });
      }

      let totalQty = 0;
      let totalAmount = new Decimal(0);
      for (const plan of plans) {
        const costPrice = new Decimal(plan.product.costPrice).toDecimalPlaces(
          2,
          Decimal.ROUND_HALF_UP,
        );
        const amount = costPrice
          .mul(Math.abs(plan.item.adjustQty))
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        await plan.product.update({ stockQty: plan.afterQty }, { transaction });
        await StockLog.create(
          buildStockLogPayload({
            productId: plan.product.id,
            userId: input.operatorId,
            type: 'adjust',
            quantity: plan.item.adjustQty,
            beforeQty: plan.beforeQty,
            afterQty: plan.product.stockQty,
            refType: `adjust:${type}`,
            refId: batchRefId,
            remark: plan.item.reason ?? remark,
            costPriceSnapshot: costPrice.toFixed(2),
            amountSnapshot: amount.toFixed(2),
          }),
          { transaction },
        );

        totalQty += Math.abs(plan.item.adjustQty);
        totalAmount = totalAmount.plus(amount);
      }

      const result: StockAdjustmentReceipt = {
        batchRefId,
        type,
        totalQty,
        totalAmount: totalAmount.toFixed(2),
        amountStatus: 'recorded',
      };
      if (idempotency.request) {
        idempotency.request.resultJson = result;
        await idempotency.request.save({ transaction });
      }
      await transaction.commit();
      return result;
    } catch (error) {
      await rollbackTransactionSafely(transaction);
      throw error;
    }
  }

  /**
   * Check if stock is sufficient without locking.
   * Useful for pre-validation.
   */
  async checkStock(productId: number, quantity: number): Promise<boolean> {
    if (!Number.isFinite(Number(quantity)) || Number(quantity) <= 0) {
      throw new Error('数量必须大于0');
    }
    const product = await Product.findByPk(productId);
    if (!product) throw new Error(`Product ${productId} not found`);
    return product.stockQty >= quantity;
  }

  /**
   * Deduct stock with pessimistic locking.
   * MUST be called within a transaction.
   */
  async deductStock(
    productId: number,
    quantity: number,
    refType: string,
    refId: number,
    operatorId: number,
    transaction: Transaction,
    type: 'sales_out' | 'advance_delivery_out' | 'purchase_return' = 'sales_out',
    remark?: string,
  ): Promise<void> {
    // 1. Lock the product row in the shared transaction resource order.
    const [product] = await lockProductsInTransactionOrder([productId], transaction);

    if (!product) throw new Error(`Product ${productId} not found`);

    // 2. Double check availability after lock
    assertSufficientStock({ productName: product.name, stockQty: product.stockQty, quantity });

    const stockChange = buildStockDeduction({ stockQty: product.stockQty, quantity });

    // 3. Update stock
    product.stockQty = stockChange.afterQty;
    await product.save({ transaction });

    // 4. Create Audit Log
    await StockLog.create(
      buildStockLogPayload({
        productId,
        userId: operatorId,
        type,
        quantity: stockChange.logQuantity,
        beforeQty: stockChange.beforeQty,
        afterQty: product.stockQty,
        refType,
        refId,
        remark,
      }),
      { transaction },
    );
  }

  /**
   * Deduct stock for purchase returns with pessimistic locking.
   * MUST be called within a transaction.
   */
  async returnPurchaseStock(
    productId: number,
    quantity: number,
    refId: number,
    operatorId: number,
    transaction: Transaction,
    remark?: string,
  ): Promise<void> {
    await this.deductStock(
      productId,
      quantity,
      'purchase_return',
      refId,
      operatorId,
      transaction,
      'purchase_return',
      remark,
    );
  }

  /**
   * Add stock (for returns/purchases) with locking.
   * @param type - 库存变动类型：'purchase_in' | 'sales_return' | 'adjust' | 'transfer' | 'advance_delivery_cancel'
   */
  async addStock(
    productId: number,
    quantity: number,
    refType: string,
    refId: number,
    operatorId: number,
    transaction: Transaction,
    type:
      | 'purchase_in'
      | 'sales_return'
      | 'adjust'
      | 'transfer'
      | 'advance_delivery_cancel' = 'purchase_in',
    remark?: string,
    returnCost?: number | { totalAmount: string },
  ): Promise<void> {
    const [product] = await lockProductsInTransactionOrder([productId], transaction);

    if (!product) throw new Error(`Product ${productId} not found`);

    const isReturn = type === 'sales_return' || type === 'advance_delivery_cancel';
    let incomingCostAmount: Decimal | undefined;
    if (isReturn || returnCost !== undefined) {
      try {
        if (returnCost === null || returnCost === undefined) throw new Error('成本缺失');
        incomingCostAmount =
          typeof returnCost === 'number'
            ? new Decimal(returnCost).mul(quantity)
            : new Decimal(returnCost.totalAmount);
        if (!incomingCostAmount.isFinite() || incomingCostAmount.isNegative())
          throw new Error('成本无效');
      } catch {
        throw badRequest('库存回补缺少有效的原出库成本', 'MISSING_RETURN_COST');
      }
    }
    const stockChange = buildStockIncrease({ stockQty: product.stockQty, quantity });
    if (incomingCostAmount !== undefined) {
      // 在同一商品行锁内同时回补数量和原出库成本，不能沿用后续采购改变的均价。
      product.costPrice = new Decimal(stockChange.beforeQty)
        .mul(product.costPrice)
        .plus(incomingCostAmount)
        .div(stockChange.afterQty)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();
    }
    product.stockQty = stockChange.afterQty;
    await product.save({ transaction });

    await StockLog.create(
      buildStockLogPayload({
        productId,
        userId: operatorId,
        type,
        quantity: stockChange.logQuantity,
        beforeQty: stockChange.beforeQty,
        afterQty: product.stockQty,
        refType,
        refId,
        remark,
      }),
      { transaction },
    );
  }
}
