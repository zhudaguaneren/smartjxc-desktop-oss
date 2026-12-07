import { Op, type WhereOptions } from 'sequelize';

import { PurchaseItem, PurchaseOrder, Supplier, User, sequelize } from '../../models';
import { ExactDecimal, sqliteOrderAmountCents } from '../../config/standaloneSqliteDecimals';
import { getBoundStandaloneSqliteSequelize } from '../../config/standaloneSqliteSequelize';
import {
  appendSupplierName,
  buildSupplierNameSetMapFromPurchaseOrders,
} from '../../utils/orderListBuilders';
import { buildPurchaseListQuery } from './purchaseListQuery';
import { eachPage } from '../balanceReconciliationReader';

type PurchaseListOrder = Record<string, unknown> & {
  id?: number | string;
  supplierNames?: string[];
};

type PurchaseListStatsRow = {
  totalAmount?: number | string | null;
  paidAmount?: number | string | null;
  pendingAmount?: number | string | null;
};

const readSqlitePurchaseStats = (where: WhereOptions): Promise<PurchaseListStatsRow> =>
  sequelize.transaction({ readOnly: true }, async (transaction) => {
    let total = new ExactDecimal(0);
    let paid = new ExactDecimal(0);
    let returned = new ExactDecimal(0);
    await eachPage(
      (options) => PurchaseOrder.findAll(options),
      { where, attributes: ['id', 'totalAmount', 'paidAmount', 'returnedAmount'], transaction },
      (rows) => {
        for (const row of rows) {
          total = total.plus(row.totalAmount ?? 0);
          paid = paid.plus(row.paidAmount ?? 0);
          returned = returned.plus(row.returnedAmount ?? 0);
        }
      },
    );
    return {
      totalAmount: total.toFixed(2),
      paidAmount: paid.toFixed(2),
      pendingAmount: total.minus(paid).minus(returned).toFixed(2),
    };
  });

export const getPurchaseListResult = async (query: Record<string, unknown>) => {
  const { page, pageSize, offset, resolvedSortField, resolvedSortOrder, hasExplicitStatus, where } =
    buildPurchaseListQuery(query);
  const sqlite = getBoundStandaloneSqliteSequelize() === sequelize;

  const { count, rows } = await PurchaseOrder.findAndCountAll({
    where,
    include: [
      { model: Supplier, as: 'purchaseSupplier' },
      { model: User, as: 'creator', attributes: ['id', 'username', 'realName'] },
    ],
    offset,
    limit: Number(pageSize),
    order:
      sqlite && resolvedSortField === 'totalAmount'
        ? [
            [sqliteOrderAmountCents('PurchaseOrder.total_amount'), resolvedSortOrder],
            ['id', 'ASC'],
          ]
        : [[resolvedSortField, resolvedSortOrder]],
    distinct: true,
  });

  const resultList = rows.map((row) => row.toJSON() as unknown as PurchaseListOrder);
  const purchaseOrderIds = resultList
    .map((order) => Number(order.id))
    .filter((id: number) => Number.isInteger(id));

  const supplierNameMap = buildSupplierNameSetMapFromPurchaseOrders(resultList);

  if (purchaseOrderIds.length > 0) {
    const purchaseItems = await PurchaseItem.findAll({
      where: { orderId: { [Op.in]: purchaseOrderIds } },
      attributes: ['orderId'],
      include: [{ model: Supplier, as: 'supplier', attributes: ['name'] }],
    });

    for (const item of purchaseItems as Array<{
      orderId?: number | string;
      supplier?: { name?: string };
    }>) {
      appendSupplierName(
        supplierNameMap,
        Number.isInteger(Number(item?.orderId)) ? Number(item.orderId) : null,
        item?.supplier?.name,
      );
    }
  }

  for (const order of resultList) {
    if (!order?.id) continue;
    order.supplierNames = Array.from(supplierNameMap.get(Number(order.id)) || new Set<string>());
  }

  const statsWhere = { ...where };
  if (!hasExplicitStatus) {
    statsWhere.status = { [Op.in]: ['draft', 'completed', 'partially_returned'] };
  }

  const statsRow = sqlite
    ? await readSqlitePurchaseStats(statsWhere)
    : (((
        await PurchaseOrder.findAll({
          where: statsWhere,
          attributes: [
            [sequelize.literal('COALESCE(SUM(total_amount), 0)'), 'totalAmount'],
            [sequelize.literal('COALESCE(SUM(paid_amount), 0)'), 'paidAmount'],
            [
              sequelize.literal(
                'COALESCE(SUM(total_amount - paid_amount - COALESCE(returned_amount, 0)), 0)',
              ),
              'pendingAmount',
            ],
          ],
          raw: true,
        })
      )[0] as PurchaseListStatsRow) ?? {});

  return {
    list: resultList,
    total: count,
    page: Number(page),
    pageSize: Number(pageSize),
    summaryStats: {
      totalCount: count,
      totalAmount: Number(statsRow.totalAmount) || 0,
      paidAmount: Number(statsRow.paidAmount) || 0,
      pendingAmount: Number(statsRow.pendingAmount) || 0,
    },
  };
};
