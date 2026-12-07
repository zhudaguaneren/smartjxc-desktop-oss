import { NextFunction, Request, Response, Router } from 'express';
import { body } from 'express-validator';
import { Customer, SalesOrder, SystemConfig, CustomerAddress } from '../models';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { logAction } from '../utils/logger';
import { Op, fn, col } from 'sequelize';
import sequelize from '../config/database';
import { escapeLikePattern } from '../utils/escapeLike';
import {
  CUSTOMER_MASTER_DATA_FIELDS,
  findProtectedMasterDataField,
  getProtectedMasterDataFieldMessage,
  pickMasterDataPayload,
  type CustomerMasterDataPayload,
} from '../utils/masterDataPayload';

const router = Router();

type CustomerWhere = Record<string | symbol, unknown>;
type CustomerAddressPayload = {
  id?: number;
  customerId?: number;
  contactPerson?: string;
  contactPhone?: string;
  branchName?: string;
  address: string;
  isDefault?: number;
};
const getAddressPayloads = (value: unknown): CustomerAddressPayload[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is CustomerAddressPayload => {
    if (typeof item !== 'object' || item === null) {
      return false;
    }

    const address = (item as { address?: unknown }).address;
    return typeof address === 'string' && address.trim().length > 0;
  });
};

// 获取客户列表
router.get(
  '/',
  authMiddleware,
  requirePermission('customers:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page = 1, pageSize = 10, keyword, status } = req.query;
      const offset = (Number(page) - 1) * Number(pageSize);

      const where: CustomerWhere = {};
      if (keyword) {
        const safeKeyword = escapeLikePattern(String(keyword));
        where[Op.or] = [
          { name: { [Op.like]: `%${safeKeyword}%` } },
          { shortName: { [Op.like]: `%${safeKeyword}%` } },
          { code: { [Op.like]: `%${safeKeyword}%` } },
        ];
      }
      if (status !== undefined) where.status = status;

      const { count, rows } = await Customer.findAndCountAll({
        where,
        offset,
        limit: Number(pageSize),
        order: [['createdAt', 'DESC']],
      });

      const list = rows.map((row) => {
        const customer = { ...(row.get({ plain: true }) as unknown as Record<string, unknown>) };
        delete customer.portalAccount;
        return customer;
      });

      res.json({
        success: true,
        data: { list, total: count, page: Number(page), pageSize: Number(pageSize) },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 获取所有客户（用于下拉选择）
router.get(
  '/all',
  authMiddleware,
  requirePermission('customers:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const customers = await Customer.findAll({
        where: { status: 1 },
        include: [{ model: CustomerAddress, as: 'addresses' }],
        order: [['name', 'ASC']],
      });
      res.json({ success: true, data: customers });
    } catch (error) {
      next(error);
    }
  },
);

// 搜索客户
router.get(
  '/search',
  authMiddleware,
  requirePermission('customers:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { keyword } = req.query;
      const safeKeyword = escapeLikePattern(String(keyword || ''));
      const customers = await Customer.findAll({
        where: {
          status: 1,
          [Op.or]: [
            { name: { [Op.like]: `%${safeKeyword}%` } },
            { shortName: { [Op.like]: `%${safeKeyword}%` } },
            { code: { [Op.like]: `%${safeKeyword}%` } },
          ],
        },
        limit: 20,
      });
      res.json({ success: true, data: customers });
    } catch (error) {
      next(error);
    }
  },
);

// 获取单个客户
router.get(
  '/:id',
  authMiddleware,
  requirePermission('customers:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const customer = await Customer.findByPk(req.params.id, {
        include: [{ model: CustomerAddress, as: 'addresses' }],
      });
      if (!customer) {
        return res.status(404).json({ success: false, message: '客户不存在' });
      }
      res.json({ success: true, data: customer });
    } catch (error) {
      next(error);
    }
  },
);

// 生成客户编码
const generateCustomerCode = async (): Promise<string> => {
  // 从系统设置获取前缀
  const prefixConfig = await SystemConfig.findOne({
    where: { configKey: 'code_prefix_customer' },
  });
  const prefix = prefixConfig?.configValue || 'C';

  // 查找使用该前缀的最大编号
  const lastCustomer = await Customer.findOne({
    where: {
      code: {
        [Op.like]: `${prefix}%`,
      },
    },
    order: [
      [fn('LENGTH', col('code')), 'DESC'],
      ['code', 'DESC'],
    ],
  });

  let nextNumber = 1;
  if (lastCustomer && lastCustomer.code) {
    const regex = new RegExp(`^${prefix}(\\d+)$`);
    const match = lastCustomer.code.match(regex);
    if (match) {
      nextNumber = parseInt(match[1], 10) + 1;
    }
  }

  return `${prefix}${nextNumber.toString().padStart(5, '0')}`;
};

// 创建客户
router.post(
  '/',
  authMiddleware,
  requirePermission('customers:manage'),
  [
    body('name').trim().notEmpty().withMessage('客户名称不能为空'),
    body('shortName').optional().trim(),
    body('contactPerson').optional().trim().notEmpty().withMessage('联系人不能为空'),
    body('contactPhone').optional().trim().isMobilePhone('zh-CN').withMessage('联系电话格式不正确'),
    body('status').optional().isInt({ min: 0, max: 1 }).withMessage('状态值无效'),
  ],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const protectedField = findProtectedMasterDataField(req.body);
      if (protectedField) {
        return res.status(400).json({
          success: false,
          message: getProtectedMasterDataFieldMessage(protectedField),
        });
      }

      const customerPayload = pickMasterDataPayload<CustomerMasterDataPayload>(
        req.body,
        CUSTOMER_MASTER_DATA_FIELDS,
      );

      // Auto-generate code if not provided
      if (!customerPayload.code) {
        customerPayload.code = await generateCustomerCode();
      }

      // Ensure uniqueness
      const existingCustomer = await Customer.findOne({ where: { code: customerPayload.code } });
      if (existingCustomer) {
        // If collision, regenerate with next number
        customerPayload.code = await generateCustomerCode();
      }
      const code = customerPayload.code as string;

      const result = await sequelize.transaction(async (t) => {
        const customer = await Customer.create(
          {
            ...customerPayload,
            code,
            name: customerPayload.name as string,
          },
          { transaction: t },
        );

        if (req.body.addresses && Array.isArray(req.body.addresses)) {
          const addresses = getAddressPayloads(req.body.addresses).map((addr) => ({
            ...addr,
            customerId: customer.id,
          }));
          await CustomerAddress.bulkCreate(addresses, { transaction: t });
        }

        return customer;
      });

      const customer = result;

      // Log creation
      await logAction(
        req.user?.userId,
        req.user?.username,
        '客户管理',
        '创建客户',
        `创建客户 ${customer.name} (${customer.code})`,
        req.ip,
        customer.id.toString(),
      );

      res.json({ success: true, data: customer, message: '创建成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 更新客户
router.put(
  '/:id',
  authMiddleware,
  requirePermission('customers:manage'),
  [
    body('name').optional().trim().notEmpty().withMessage('客户名称不能为空'),
    body('shortName').optional().trim(),
    body('code').optional().trim().notEmpty().withMessage('客户编码不能为空'),
    body('contactPerson').optional().trim().notEmpty().withMessage('联系人不能为空'),
    body('contactPhone').optional().trim().isMobilePhone('zh-CN').withMessage('联系电话格式不正确'),
    body('status').optional().isInt({ min: 0, max: 1 }).withMessage('状态值无效'),
  ],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const protectedField = findProtectedMasterDataField(req.body);
      if (protectedField) {
        return res.status(400).json({
          success: false,
          message: getProtectedMasterDataFieldMessage(protectedField),
        });
      }

      const customer = await Customer.findByPk(req.params.id);
      if (!customer) {
        return res.status(404).json({ success: false, message: '客户不存在' });
      }

      const customerPayload = pickMasterDataPayload<CustomerMasterDataPayload>(
        req.body,
        CUSTOMER_MASTER_DATA_FIELDS,
      );

      await sequelize.transaction(async (t) => {
        await customer.update(customerPayload, { transaction: t });

        if (req.body.addresses && Array.isArray(req.body.addresses)) {
          const newAddresses = getAddressPayloads(req.body.addresses);
          const currentAddresses = await CustomerAddress.findAll({
            where: { customerId: customer.id },
            transaction: t,
          });

          // Identify IDs to delete
          const newIds = newAddresses
            .map((address) => address.id)
            .filter((id): id is number => typeof id === 'number');
          const idsToDelete = currentAddresses
            .filter((a) => !newIds.includes(a.id))
            .map((a) => a.id);

          if (idsToDelete.length > 0) {
            await CustomerAddress.destroy({
              where: { id: idsToDelete },
              transaction: t,
            });
          }

          // Update or Create
          for (const addr of newAddresses) {
            if (addr.id) {
              const existing = currentAddresses.find((a) => a.id === addr.id);
              if (existing) {
                await existing.update(addr, { transaction: t });
              }
            } else {
              await CustomerAddress.create(
                { ...addr, customerId: customer.id },
                { transaction: t },
              );
            }
          }
        }
      });

      // Log update
      await logAction(
        req.user?.userId,
        req.user?.username,
        '客户管理',
        '更新客户',
        `更新客户 ${customer.name} (${customer.code})`,
        req.ip,
        customer.id.toString(),
      );

      res.json({ success: true, data: customer, message: '更新成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 重算客户余额
router.post(
  '/:id/recalculate-balance',
  authMiddleware,
  requirePermission('customers:manage'),
  (_req: Request, res: Response) =>
    res.status(409).json({
      success: false,
      message: '客户余额重算功能已停用，请使用只读对账报告核对余额差异',
    }),
);

// 批量重算所有客户余额
router.post(
  '/recalculate-all-balances',
  authMiddleware,
  requirePermission('customers:manage'),
  (_req: Request, res: Response) =>
    res.status(409).json({
      success: false,
      message: '客户余额重算功能已停用，请使用只读对账报告核对余额差异',
    }),
);

// 删除客户
router.delete(
  '/:id',
  authMiddleware,
  requirePermission('customers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const customer = await Customer.findByPk(req.params.id);
      if (!customer) {
        return res.status(404).json({ success: false, message: '客户不存在' });
      }

      // 检查是否有未结清余额（使用容差值避免浮点数精度问题）
      if (Math.abs(customer.balance) > 0.01) {
        return res.status(400).json({
          success: false,
          message: `该客户存在未结清余额 ${customer.balance.toFixed(2)} 元，无法删除`,
        });
      }

      // 检查是否被销售单引用
      const salesOrderCount = await SalesOrder.count({
        where: { customerId: customer.id },
      });
      if (salesOrderCount > 0) {
        return res.status(400).json({
          success: false,
          message: '该客户已被销售单引用，无法删除',
        });
      }

      await customer.destroy();

      // Log deletion
      await logAction(
        req.user?.userId,
        req.user?.username,
        '客户管理',
        '删除客户',
        `删除客户 ${customer.name} (${customer.code})`,
        req.ip,
        customer.id.toString(),
      );

      res.json({ success: true, message: '删除成功' });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
