import { Router, type Request, type Response, type RequestHandler } from 'express';
import { body, param, query } from 'express-validator';
import { Op } from 'sequelize';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import Product from '../models/Product';
import { stocktakeService } from '../services/stocktakeService';
import { stocktakeSelectionService } from '../services/stocktakeSelectionService';
import { MAX_STOCKTAKE_ITEMS } from '../services/stocktakeRules';
import type { StocktakeStatus } from '../../../shared/contracts/stocktake.runtime';

const { STOCKTAKE_STATUSES } =
  require('../../../shared/contracts/stocktake.runtime.js') as typeof import('../../../shared/contracts/stocktake.runtime');
const router = Router();
const handle =
  (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => {
    return handler(req, res).catch(next);
  };
const id = () =>
  param('id').isInt({ min: 1, max: 2147483647 }).withMessage('盘点单编号无效').toInt();
const version = () =>
  body('version')
    .custom(
      (value: unknown) =>
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value >= 0 &&
        value < 2147483647,
    )
    .withMessage('盘点版本号无效');
const isId = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const remark = () =>
  body('remark').optional().isString().isLength({ max: 2000 }).withMessage('说明不能超过2000字');
const scalarQuery = (name: string) =>
  query(name)
    .optional()
    .custom((value: unknown) => typeof value === 'string')
    .withMessage(`${name}参数格式不正确`)
    .bail();
const productFilters = () => [
  scalarQuery('keyword').trim().isLength({ max: 100 }).withMessage('搜索词不能超过100字'),
  scalarQuery('categoryId').isInt({ min: 1, max: 2147483647 }).withMessage('分类编号无效').toInt(),
  scalarQuery('stockOnly').isIn(['true', 'false']).withMessage('库存筛选参数无效'),
];
const readProductFilters = (req: Request) => ({
  keyword: typeof req.query.keyword === 'string' ? req.query.keyword : undefined,
  categoryId: req.query.categoryId === undefined ? undefined : Number(req.query.categoryId),
  stockOnly: req.query.stockOnly === 'true',
});

router.use(authMiddleware, requirePermission('stock:view'));

router.get(
  '/products',
  query('keyword').optional().isString().trim().isLength({ max: 100 }),
  validateRequest,
  handle(async (req, res) => {
    const keyword = typeof req.query.keyword === 'string' ? req.query.keyword : '';
    const products = await Product.findAll({
      where: {
        status: 1,
        ...(keyword
          ? {
              [Op.or]: [
                { code: { [Op.like]: `%${keyword}%` } },
                { name: { [Op.like]: `%${keyword}%` } },
              ],
            }
          : {}),
      },
      attributes: ['id', 'code', 'name', 'unit', 'stockQty'],
      order: [['code', 'ASC']],
      limit: 50,
    });
    res.json({ success: true, data: products });
  }),
);

router.get(
  '/product-options',
  ...productFilters(),
  scalarQuery('page').isInt({ min: 1, max: 1000000 }).withMessage('页码无效').toInt(),
  scalarQuery('pageSize').isInt({ min: 1, max: 100 }).withMessage('每页数量必须为1至100').toInt(),
  scalarQuery('ids')
    .custom((value: string) => {
      const ids = value.split(',');
      return (
        ids.length <= MAX_STOCKTAKE_ITEMS &&
        new Set(ids).size === ids.length &&
        ids.every((id) => /^[1-9]\d*$/.test(id) && isId(Number(id)))
      );
    })
    .withMessage('已选商品编号列表无效'),
  validateRequest,
  handle(async (req, res) => {
    const data = await stocktakeSelectionService.options({
      ...readProductFilters(req),
      page: Number(req.query.page) || 1,
      pageSize: Number(req.query.pageSize) || 50,
      ...(typeof req.query.ids === 'string' ? { ids: req.query.ids.split(',').map(Number) } : {}),
    });
    res.json({ success: true, data });
  }),
);

router.get(
  '/product-selection',
  ...productFilters(),
  validateRequest,
  handle(async (req, res) => {
    res.json({
      success: true,
      data: await stocktakeSelectionService.selection(readProductFilters(req)),
    });
  }),
);

router.get(
  '/product-categories',
  handle(async (_req, res) => {
    res.json({ success: true, data: await stocktakeSelectionService.categories() });
  }),
);

router.get(
  '/',
  query('page').optional().isInt({ min: 1, max: 1000000 }).toInt(),
  query('pageSize').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('keyword').optional().isString().trim().isLength({ max: 100 }),
  query('status').optional().isIn(STOCKTAKE_STATUSES),
  validateRequest,
  handle(async (req, res) => {
    const data = await stocktakeService.list({
      page: Number(req.query.page) || 1,
      pageSize: Number(req.query.pageSize) || 20,
      keyword: req.query.keyword as string | undefined,
      status: req.query.status as StocktakeStatus | undefined,
    });
    res.json({ success: true, data });
  }),
);

router.get(
  '/:id',
  id(),
  validateRequest,
  handle(async (req, res) => {
    res.json({ success: true, data: await stocktakeService.get(Number(req.params.id)) });
  }),
);

router.post(
  '/',
  requirePermission('stock:count'),
  body('title')
    .isString()
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('请填写100字以内的盘点名称'),
  body('productIds')
    .isArray({ min: 1, max: MAX_STOCKTAKE_ITEMS })
    .withMessage(`请选择1至${MAX_STOCKTAKE_ITEMS}个商品`),
  body('productIds.*').custom(isId).withMessage('商品编号无效'),
  remark(),
  validateRequest,
  handle(async (req, res) => {
    res
      .status(201)
      .json({ success: true, data: await stocktakeService.create(req.body, req.user!) });
  }),
);

router.put(
  '/:id',
  requirePermission('stock:count'),
  id(),
  version(),
  remark(),
  body('items').isArray({ min: 1, max: MAX_STOCKTAKE_ITEMS }),
  body('items.*.productId').custom(isId),
  body('items.*.countedQty')
    .custom(
      (value: unknown) =>
        value === null ||
        (typeof value === 'number' &&
          Number.isSafeInteger(value) &&
          value >= 0 &&
          value <= 2147483647),
    )
    .withMessage('实盘数量必须是非负整数，未盘商品请留空'),
  body('items.*.reason')
    .optional()
    .isString()
    .isLength({ max: 500 })
    .withMessage('差异原因不能超过500字'),
  validateRequest,
  handle(async (req, res) => {
    res.json({
      success: true,
      data: await stocktakeService.save(Number(req.params.id), req.body, req.user!),
    });
  }),
);

for (const action of ['submit', 'confirm', 'reject', 'cancel', 'refresh'] as const) {
  router.post(
    `/:id/${action}`,
    requirePermission(
      action === 'confirm' || action === 'reject' ? 'stock:count:approve' : 'stock:count',
    ),
    id(),
    version(),
    body('reason')
      .optional()
      .isString()
      .trim()
      .isLength({ max: 500 })
      .withMessage('原因不能超过500字'),
    ...(action === 'reject' || action === 'cancel'
      ? [body('reason').isString().trim().notEmpty().withMessage('请填写原因')]
      : []),
    validateRequest,
    handle(async (req, res) => {
      res.json({
        success: true,
        data: await stocktakeService.act(
          Number(req.params.id),
          action,
          req.body.version,
          req.user!,
          req.body.reason,
        ),
      });
    }),
  );
}

export default router;
