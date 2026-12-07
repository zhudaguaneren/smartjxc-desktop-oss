import { QueryTypes, Transaction } from 'sequelize';
import sequelize from '../config/database';
import Category from '../models/Category';
import { badRequest } from '../utils/errors';
import { MAX_STOCKTAKE_ITEMS } from './stocktakeRules';

export interface StocktakeProductFilters {
  keyword?: string;
  categoryId?: number;
  stockOnly?: boolean;
}

export interface StocktakeProductOption {
  id: number;
  code: string;
  name: string;
  unit: string | null;
  stockQty: number;
  categoryId: number | null;
  categoryName: string | null;
}

export interface StocktakeProductCategory {
  id: number;
  name: string;
  parentId: number | null;
}

async function buildFilters(
  input: StocktakeProductFilters & { ids?: number[] },
  transaction: Transaction,
) {
  const conditions = [
    'p.status = 1',
    `NOT EXISTS (
      SELECT 1 FROM stocktake_items si
      INNER JOIN stocktakes st ON st.id = si.stocktake_id
      WHERE si.product_id = p.id AND st.status IN (:activeStatuses)
    )`,
  ];
  const replacements: Record<string, string | number | string[] | number[]> = {
    activeStatuses: ['draft', 'pending'],
  };
  if (input.keyword) {
    conditions.push('(p.code LIKE :keyword OR p.name LIKE :keyword)');
    replacements.keyword = `%${input.keyword}%`;
  }
  if (input.stockOnly) conditions.push('p.stock_qty > 0');
  if (input.ids !== undefined) {
    conditions.push('p.id IN (:ids)');
    replacements.ids = input.ids;
  }
  if (input.categoryId !== undefined) {
    // 一次读取层级，在内存中展开后代；visited 也保护历史异常循环关系。
    const categories = await Category.findAll({
      attributes: ['id', 'parentId'],
      raw: true,
      transaction,
    });
    const children = new Map<number, number[]>();
    for (const category of categories) {
      if (category.parentId === null || category.parentId === undefined) continue;
      const ids = children.get(category.parentId) || [];
      ids.push(category.id);
      children.set(category.parentId, ids);
    }
    const categoryIds = new Set<number>();
    const pending = [input.categoryId];
    while (pending.length) {
      const id = pending.pop()!;
      if (categoryIds.has(id)) continue;
      categoryIds.add(id);
      pending.push(...(children.get(id) || []));
    }
    conditions.push('p.category_id IN (:categoryIds)');
    replacements.categoryIds = [...categoryIds];
  }
  // 所有可变查询值通过 replacements 传入；这里仅组合固定 SQL 条件。
  return { where: conditions.join(' AND '), replacements };
}

const readSnapshot = <T>(work: (transaction: Transaction) => Promise<T>): Promise<T> =>
  sequelize.transaction(
    { readOnly: true, isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
    work,
  );

export const stocktakeSelectionService = {
  async categories(): Promise<StocktakeProductCategory[]> {
    const rows = await Category.findAll({
      attributes: ['id', 'name', 'parentId'],
      order: [
        ['sort', 'ASC'],
        ['id', 'ASC'],
      ],
      raw: true,
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      parentId: row.parentId !== undefined && row.parentId !== null ? row.parentId : null,
    }));
  },

  async options(
    input: StocktakeProductFilters & { page: number; pageSize: number; ids?: number[] },
  ) {
    return readSnapshot(async (transaction) => {
      const { where, replacements } = await buildFilters(input, transaction);
      const [count] = await sequelize.query<{ total: number | string }>(
        `SELECT COUNT(*) AS total FROM products p WHERE ${where}`,
        { replacements, type: QueryTypes.SELECT, transaction },
      );
      const items = await sequelize.query<StocktakeProductOption>(
        `SELECT p.id, p.code, p.name, p.unit, p.stock_qty AS stockQty,
                p.category_id AS categoryId, c.name AS categoryName
         FROM products p LEFT JOIN categories c ON c.id = p.category_id
         WHERE ${where} ORDER BY p.code ASC, p.id ASC LIMIT :limit OFFSET :offset`,
        {
          replacements: {
            ...replacements,
            limit: input.pageSize,
            offset: (input.page - 1) * input.pageSize,
          },
          type: QueryTypes.SELECT,
          transaction,
        },
      );
      return { items, total: Number(count.total), page: input.page, pageSize: input.pageSize };
    });
  },

  async selection(
    input: StocktakeProductFilters,
  ): Promise<{ productIds: number[]; total: number }> {
    return readSnapshot(async (transaction) => {
      const { where, replacements } = await buildFilters(input, transaction);
      // 多读一项用于检测上限，超过时必须报错，不将截断结果当作全选。
      const rows = await sequelize.query<{ id: number }>(
        `SELECT p.id FROM products p WHERE ${where} ORDER BY p.code ASC, p.id ASC LIMIT :limit`,
        {
          replacements: { ...replacements, limit: MAX_STOCKTAKE_ITEMS + 1 },
          type: QueryTypes.SELECT,
          transaction,
        },
      );
      if (rows.length > MAX_STOCKTAKE_ITEMS) {
        throw badRequest(
          `当前筛选匹配超过${MAX_STOCKTAKE_ITEMS}个商品，请缩小筛选范围后全选`,
          'STOCKTAKE_SELECTION_TOO_LARGE',
        );
      }
      return { productIds: rows.map((row) => row.id), total: rows.length };
    });
  },
};
