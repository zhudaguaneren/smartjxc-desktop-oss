import { ApiError } from '../utils/errors';
import { runInTransaction } from '../services/transactionService';
import express, { NextFunction, Request, Response } from 'express';
import { Op, type Transaction } from 'sequelize';
import Quote from '../models/Quote';
import QuoteItem from '../models/QuoteItem';
import Customer from '../models/Customer';
import Product from '../models/Product';
import SalesOrder from '../models/SalesOrder';
import SalesItem from '../models/SalesItem';
import User from '../models/User';
import SystemConfig from '../models/SystemConfig';
import OrderCounter from '../models/OrderCounter';
import { authMiddleware, requirePermission } from '../middleware/auth';
import sequelize from '../config/database';
import { ExactDecimal } from '../config/standaloneSqliteDecimals';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import { QUOTE_CANCEL_REASON_CONFIG } from '../../../shared/constants/quote.runtime.js';
import { generateOrderNo } from './sales/salesRouteSupport';
import { eachPage } from '../services/balanceReconciliationReader';
import {
  normalizeQuoteContact,
  normalizeQuoteItems,
  QuotePayloadValidationError,
  validatePersistedQuoteItems,
} from './quotesPayload';

const router = express.Router();

type QuoteWhere = Record<string | symbol, unknown>;
const editableQuoteStatuses = ['draft', 'sent', 'accepted', 'rejected', 'expired'];
const statusPatchableQuoteStatuses = [...editableQuoteStatuses, 'cancelled'];
const cancellableQuoteStatuses = ['draft', 'sent', 'accepted'];
const convertibleQuoteStatuses = ['sent', 'accepted'];
const validQuoteCancelReasonCodes = Object.keys(QUOTE_CANCEL_REASON_CONFIG);

async function sumSqliteQuotes(where: QuoteWhere, transaction: Transaction): Promise<number> {
  let total = new ExactDecimal(0);
  await eachPage(
    (options) => Quote.findAll(options),
    { attributes: ['id', 'totalAmount'], where, transaction },
    (quotes) => {
      for (const quote of quotes) total = total.plus(quote.totalAmount ?? 0);
    },
  );
  return total.toNumber();
}

// 生成报价单号 - 使用日期+每日序号，格式：BJ20260205-001
const generateQuoteNo = async (transaction?: Transaction): Promise<string> => {
  // 从数据库读取配置的前缀
  let prefix = 'BJ';
  try {
    const config = await SystemConfig.findOne({
      where: { configKey: 'order_prefix_quote' },
      ...(transaction ? { transaction } : {}),
    });
    if (config && config.configValue) {
      prefix = config.configValue.toUpperCase();
    }
  } catch {
    // 读取配置失败时使用默认前缀
  }

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const dateStr = `${y}-${m}-${d}`; // YYYY-MM-DD format for database
  const dateDisplay = `${y}${m}${d}`; // YYYYMMDD format for display

  // 使用事务确保计数器的原子性
  const next = async (t: Transaction) => {
    // 查找或创建当天的计数器
    const [counter] = await OrderCounter.findOrCreate({
      where: {
        orderType: 'BJ',
        counterDate: dateStr,
      },
      defaults: {
        orderType: 'BJ',
        counterDate: dateStr,
        currentCounter: 0,
      },
      transaction: t,
      lock: true, // 锁定行以防止并发问题
    });

    // 增加计数器
    counter.currentCounter += 1;
    await counter.save({ transaction: t });

    // 格式化订单号：BJ20260205-001
    const counterStr = String(counter.currentCounter).padStart(3, '0');
    return `${prefix}${dateDisplay}-${counterStr}`;
  };

  return transaction ? next(transaction) : sequelize.transaction(next);
};

// 获取报价单列表
router.get(
  '/',
  authMiddleware,
  requirePermission('quotes:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        page = 1,
        pageSize = 10,
        keyword,
        status,
        customerId,
        startDate,
        endDate,
      } = req.query;
      const offset = (Number(page) - 1) * Number(pageSize);

      const where: QuoteWhere = {};

      if (keyword) {
        where[Op.or] = [
          { quoteNo: { [Op.like]: `%${keyword}%` } },
          { snapshot_customer_name: { [Op.like]: `%${keyword}%` } },
        ];
      }

      if (status) {
        where.status = status;
      }

      if (customerId) {
        where.customerId = customerId;
      }

      if (startDate && endDate) {
        where.createdAt = {
          [Op.between]: [new Date(startDate as string), new Date(endDate as string)],
        };
      }

      const read = async (transaction?: Transaction) => {
        const { count, rows } = await Quote.findAndCountAll({
          where,
          include: [
            {
              model: Customer,
              as: 'customer',
              attributes: ['id', 'name', 'shortName', 'contact', 'phone'],
            },
            { model: User, as: 'creator', attributes: ['id', 'username', 'realName'] },
            { model: SalesOrder, as: 'convertedOrder', attributes: ['id', 'orderNo'] },
            { model: QuoteItem, as: 'items' },
          ],
          order: transaction
            ? [
                ['createdAt', 'DESC'],
                ['id', 'ASC'],
              ]
            : [['createdAt', 'DESC']],
          limit: Number(pageSize),
          offset,
          transaction,
        });
        const [amount, draftCount, acceptedCount, convertedCount] = await Promise.all([
          transaction ? sumSqliteQuotes(where, transaction) : Quote.sum('totalAmount', { where }),
          Quote.count({ where: { ...where, status: 'draft' }, transaction }),
          Quote.count({ where: { ...where, status: 'accepted' }, transaction }),
          Quote.count({ where: { ...where, status: 'converted' }, transaction }),
        ]);
        return {
          list: rows,
          total: count,
          page: Number(page),
          pageSize: Number(pageSize),
          summary: {
            totalCount: count,
            totalAmount: amount || 0,
            draftCount,
            acceptedCount: acceptedCount + convertedCount,
          },
        };
      };
      const sqlite = getBoundStandaloneSqliteSequelize();
      const data = sqlite ? await sqlite.transaction({ readOnly: true }, read) : await read();
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

// 获取报价单详情
router.get(
  '/:id',
  authMiddleware,
  requirePermission('quotes:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const quote = await Quote.findByPk(req.params.id, {
        include: [
          { model: Customer, as: 'customer' },
          { model: User, as: 'creator', attributes: ['id', 'username', 'realName'] },
          { model: SalesOrder, as: 'convertedOrder' },
          {
            model: QuoteItem,
            as: 'items',
            include: [{ model: Product, as: 'product' }],
          },
        ],
      });

      if (!quote) {
        return res.status(404).json({ success: false, message: '报价单不存在' });
      }

      res.json({ success: true, data: quote });
    } catch (error) {
      next(error);
    }
  },
);

// 创建报价单
router.post(
  '/',
  authMiddleware,
  requirePermission('quotes:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { quote } = await runInTransaction(async (transaction) => {
        const { customerId, validUntil, remark, items, status } = req.body;
        const userId = req.user?.userId;
        const quoteContact = normalizeQuoteContact(req.body.contactPerson, req.body.contactPhone);

        let normalizedItems;
        try {
          normalizedItems = normalizeQuoteItems(items);
        } catch (error) {
          if (error instanceof QuotePayloadValidationError) {
            throw new ApiError(400, error.message);
          }
          throw error;
        }

        // 获取客户信息
        const customer = await Customer.findByPk(customerId, { transaction });
        if (!customer) {
          throw new ApiError(400, '客户不存在');
        }

        const itemsData = [];

        for (const item of normalizedItems.items) {
          const product = await Product.findByPk(item.productId, { transaction });
          if (!product) {
            throw new ApiError(400, `商品ID ${item.productId} 不存在`);
          }

          itemsData.push({
            productId: item.productId,
            quantity: item.quantity,
            price: item.price,
            amount: item.amount,
            snapshot_product_name: product.name,
            snapshot_product_code: product.code,
            snapshot_product_spec: product.spec,
            snapshot_product_unit: product.unit,
          });
        }

        // 所有输入与关联数据校验通过后再占用报价单号。
        const quoteNo = await generateQuoteNo(
          getBoundStandaloneSqliteSequelize() === sequelize ? transaction : undefined,
        );

        // 使用传入的状态，默认为 'draft'
        const quoteStatus = status && ['draft', 'sent'].includes(status) ? status : 'draft';

        // 创建报价单
        const quote = await Quote.create(
          {
            quoteNo,
            customerId,
            totalAmount: normalizedItems.totalAmount,
            validUntil,
            status: quoteStatus,
            createdBy: userId,
            remark,
            snapshot_customer_name: customer.name,
            snapshot_customer_contact: quoteContact.contactPerson ?? customer.contact,
            snapshot_customer_phone: quoteContact.contactPhone ?? customer.phone,
            snapshot_customer_address: customer.address,
          },
          { transaction },
        );

        // 创建报价单明细
        for (const itemData of itemsData) {
          await QuoteItem.create(
            {
              quoteId: quote.id,
              ...itemData,
            },
            { transaction },
          );
        }

        return { quote };
      });

      res.json({ success: true, data: quote, message: '报价单创建成功' });
    } catch (error) {
      if (error instanceof QuotePayloadValidationError) {
        return res.status(400).json({ success: false, message: error.message });
      }
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

// 更新报价单
router.put(
  '/:id',
  authMiddleware,
  requirePermission('quotes:edit'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { quote } = await runInTransaction(async (transaction) => {
        const quote = await Quote.findByPk(req.params.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!quote) {
          throw new ApiError(404, '报价单不存在');
        }

        if (quote.status === 'converted') {
          throw new ApiError(400, '已转换的报价单不能编辑');
        }

        if (quote.status === 'cancelled') {
          throw new ApiError(400, '已作废的报价单不能编辑');
        }

        await QuoteItem.findAll({
          where: { quoteId: quote.id },
          transaction,
          lock: transaction.LOCK.UPDATE,
          order: [['id', 'ASC']],
        });

        const { customerId, validUntil, remark, items, status } = req.body;
        const quoteContact = normalizeQuoteContact(req.body.contactPerson, req.body.contactPhone);

        // 如果更换了客户
        if (customerId && customerId !== quote.customerId) {
          const customer = await Customer.findByPk(customerId, { transaction });
          if (!customer) {
            throw new ApiError(400, '客户不存在');
          }
          quote.customerId = customerId;
          quote.snapshot_customer_name = customer.name;
          quote.snapshot_customer_contact = customer.contact;
          quote.snapshot_customer_phone = customer.phone;
          quote.snapshot_customer_address = customer.address;
        }

        if (quoteContact.contactPerson !== undefined) {
          quote.snapshot_customer_contact = quoteContact.contactPerson;
        }
        if (quoteContact.contactPhone !== undefined) {
          quote.snapshot_customer_phone = quoteContact.contactPhone;
        }

        // 更新报价单明细；未传 items 时保留现有明细，显式空数组则拒绝。
        if (items !== undefined) {
          let normalizedItems;
          try {
            normalizedItems = normalizeQuoteItems(items);
          } catch (error) {
            if (error instanceof QuotePayloadValidationError) {
              throw new ApiError(400, error.message);
            }
            throw error;
          }

          const itemsData = [];
          for (const item of normalizedItems.items) {
            const product = await Product.findByPk(item.productId, { transaction });
            if (!product) {
              throw new ApiError(400, `商品ID ${item.productId} 不存在`);
            }

            itemsData.push({
              quoteId: quote.id,
              productId: item.productId,
              quantity: item.quantity,
              price: item.price,
              amount: item.amount,
              snapshot_product_name: product.name,
              snapshot_product_code: product.code,
              snapshot_product_spec: product.spec,
              snapshot_product_unit: product.unit,
            });
          }

          await QuoteItem.destroy({ where: { quoteId: quote.id }, transaction });
          for (const itemData of itemsData) {
            await QuoteItem.create(itemData, { transaction });
          }

          quote.totalAmount = normalizedItems.totalAmount;
        }

        if (validUntil !== undefined) quote.validUntil = validUntil;
        if (remark !== undefined) quote.remark = remark;
        if (status && editableQuoteStatuses.includes(status)) {
          quote.status = status;
        }

        await quote.save({ transaction });
        return { quote };
      });

      res.json({ success: true, data: quote, message: '报价单更新成功' });
    } catch (error) {
      if (error instanceof QuotePayloadValidationError) {
        return res.status(400).json({ success: false, message: error.message });
      }
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

// 删除报价单
router.delete(
  '/:id',
  authMiddleware,
  requirePermission('quotes:delete'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await runInTransaction(async (transaction) => {
        const quote = await Quote.findByPk(req.params.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!quote) {
          throw new ApiError(404, '报价单不存在');
        }

        if (quote.status === 'converted') {
          throw new ApiError(400, '已转换的报价单不能删除');
        }

        await QuoteItem.findAll({
          where: { quoteId: quote.id },
          transaction,
          lock: transaction.LOCK.UPDATE,
          order: [['id', 'ASC']],
        });

        // 删除明细
        await QuoteItem.destroy({ where: { quoteId: quote.id }, transaction });
        // 删除报价单
        await quote.destroy({ transaction });
      });
      res.json({ success: true, message: '报价单删除成功' });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

// 报价单转销售单
router.post(
  '/:id/convert',
  authMiddleware,
  requirePermission('quotes:convert'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { quote, salesOrder, orderNo } = await runInTransaction(async (transaction) => {
        const quote = await Quote.findByPk(req.params.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (!quote) {
          throw new ApiError(404, '报价单不存在');
        }

        if (quote.status === 'converted') {
          throw new ApiError(409, '该报价单已转换为销售单');
        }

        if (!convertibleQuoteStatuses.includes(quote.status)) {
          throw new ApiError(409, '当前报价单状态不能转换为销售单');
        }

        const items = await QuoteItem.findAll({
          where: { quoteId: quote.id },
          transaction,
          lock: transaction.LOCK.UPDATE,
          order: [['id', 'ASC']],
        });
        if (items.length === 0) {
          throw new ApiError(400, '报价单没有明细，不能转换为销售单');
        }

        let normalizedItems;
        try {
          normalizedItems = validatePersistedQuoteItems(items, quote.totalAmount);
        } catch (error) {
          if (error instanceof QuotePayloadValidationError) {
            throw new ApiError(400, '报价单历史数据非法，不能转换为销售单');
          }
          throw error;
        }

        const orderNo = await generateOrderNo(transaction);

        // 创建销售单
        const salesOrder = await SalesOrder.create(
          {
            orderNo,
            customerId: quote.customerId,
            totalAmount: normalizedItems.totalAmount,
            receivedAmount: 0,
            businessFee: 0,
            taxCost: 0,
            transportationCost: 0,
            status: 'draft',
            createdBy: quote.createdBy, // 使用报价单的创建人，而不是当前执行转换的用户
            remark: `由报价单 ${quote.quoteNo} 转换`,
            snapshot_customer_name: quote.snapshot_customer_name,
            snapshot_customer_contact: quote.snapshot_customer_contact,
            snapshot_customer_phone: quote.snapshot_customer_phone,
            snapshot_customer_address: quote.snapshot_customer_address,
          },
          { transaction },
        );

        // 复制报价单明细到销售单明细
        for (const [index, item] of items.entries()) {
          const normalizedItem = normalizedItems.items[index];
          await SalesItem.create(
            {
              orderId: salesOrder.id,
              productId: normalizedItem.productId,
              quantity: normalizedItem.quantity,
              price: normalizedItem.price,
              amount: normalizedItem.amount,
              snapshot_product_name: item.snapshot_product_name,
              snapshot_product_code: item.snapshot_product_code,
              snapshot_product_spec: item.snapshot_product_spec,
              snapshot_product_unit: item.snapshot_product_unit,
            },
            { transaction },
          );
        }

        // 更新报价单状态
        quote.status = 'converted';
        quote.convertedOrderId = salesOrder.id;
        await quote.save({ transaction });

        return { quote, salesOrder, orderNo };
      });

      res.json({
        success: true,
        data: { quote, salesOrder },
        message: `报价单已成功转换为销售单 ${orderNo}`,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

// 更新报价单状态
router.patch(
  '/:id/status',
  authMiddleware,
  requirePermission('quotes:edit'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { quote } = await runInTransaction(async (transaction) => {
        const quote = await Quote.findByPk(req.params.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!quote) {
          throw new ApiError(404, '报价单不存在');
        }

        const { status, reason, reasonCode } = req.body;

        if (!statusPatchableQuoteStatuses.includes(status)) {
          throw new ApiError(400, '无效的状态');
        }

        if (quote.status === 'converted') {
          throw new ApiError(400, '已转换的报价单不能更改状态');
        }

        if (quote.status === 'cancelled') {
          throw new ApiError(400, '已作废的报价单不能更改状态');
        }

        if (status === 'cancelled' && !cancellableQuoteStatuses.includes(quote.status)) {
          throw new ApiError(400, '当前报价单状态不能作废');
        }

        const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
        const trimmedReasonCode = typeof reasonCode === 'string' ? reasonCode.trim() : '';
        if (status === 'cancelled') {
          if (!trimmedReasonCode) {
            throw new ApiError(400, '作废原因分类不能为空');
          }

          if (!validQuoteCancelReasonCodes.includes(trimmedReasonCode)) {
            throw new ApiError(400, '无效的作废原因分类');
          }

          if (trimmedReasonCode === 'other' && !trimmedReason) {
            throw new ApiError(400, '选择其他时必须填写补充说明');
          }

          quote.cancelReasonCode = trimmedReasonCode;
          quote.cancelReason = trimmedReason || null;
        }

        quote.status = status;
        await quote.save({ transaction });
        return { quote };
      });

      res.json({ success: true, data: quote, message: '状态更新成功' });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

export default router;
