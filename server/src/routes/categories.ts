import { Router, Request, Response, NextFunction } from 'express';
import { Op, literal } from 'sequelize';
import { body } from 'express-validator';
import { Category, Product } from '../models';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';

const router = Router();

// 获取分类列表(树形结构)
router.get(
  '/',
  authMiddleware,
  requirePermission('categories:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categories = await Category.findAll({
        where: { parentId: { [Op.is]: literal('NULL') } },
        include: [{ model: Category, as: 'children' }],
        order: [['sort', 'ASC']],
      });

      res.json({ success: true, data: categories });
    } catch (error) {
      next(error);
    }
  },
);

// 获取所有分类(平铺)
router.get(
  '/all',
  authMiddleware,
  requirePermission('categories:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categories = await Category.findAll({
        order: [['sort', 'ASC']],
      });

      res.json({ success: true, data: categories });
    } catch (error) {
      next(error);
    }
  },
);

// 创建分类
router.post(
  '/',
  authMiddleware,
  requirePermission('categories:manage'),
  [
    body('name').trim().notEmpty().withMessage('分类名称不能为空'),
    body('sort').optional().isInt({ min: 0 }).withMessage('排序值必须为非负整数'),
    body('parentId')
      .optional({ nullable: true })
      .isInt({ min: 1 })
      .withMessage('父级ID必须为正整数'),
  ],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const category = await Category.create(req.body);
      res.json({ success: true, data: category, message: '创建成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 更新分类
router.put(
  '/:id',
  authMiddleware,
  requirePermission('categories:manage'),
  [
    body('name').optional().trim().notEmpty().withMessage('分类名称不能为空'),
    body('sort').optional().isInt({ min: 0 }).withMessage('排序值必须为非负整数'),
    body('parentId')
      .optional({ nullable: true })
      .isInt({ min: 1 })
      .withMessage('父级ID必须为正整数'),
  ],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const category = await Category.findByPk(req.params.id);
      if (!category) {
        return res.status(404).json({ success: false, message: '分类不存在' });
      }

      await category.update(req.body);
      res.json({ success: true, data: category, message: '更新成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 删除分类
router.delete(
  '/:id',
  authMiddleware,
  requirePermission('categories:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const category = await Category.findByPk(req.params.id);
      if (!category) {
        return res.status(404).json({ success: false, message: '分类不存在' });
      }

      // Check if any products are using this category
      const productCount = await Product.count({ where: { categoryId: req.params.id } });
      if (productCount > 0) {
        return res.status(400).json({ success: false, message: '该分类下已有关联商品，无法删除' });
      }

      await category.destroy();
      res.json({ success: true, message: '删除成功' });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
