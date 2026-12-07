import { Op, type Transaction } from 'sequelize';
import sequelize from '../config/database';
import { ApiError, conflict } from '../utils/errors';
import {
  RETIRED_ADVANCE_DELIVERY_FINANCE_REFS,
  RETIRED_ADVANCE_DELIVERY_SALE_TYPES,
  RETIRED_ADVANCE_DELIVERY_STOCK_REFS,
  RETIRED_ADVANCE_DELIVERY_STOCK_TYPES,
} from './backupRestoreConfig';

import { RETIRED_ADVANCE_DELIVERY_TABLES } from './retiredBusinessTablePolicy';
import { retiredBusinessMarker } from './retiredBusinessMarker';
import { assertRetiredSqliteTables } from './retiredSqliteTables';

const invalidSchemaCode = 'LOCAL_RETIRED_D16_SCHEMA_INVALID';
const invalidSchemaMessage = '本机先送货结算的退役迁移状态不完整，已拒绝操作';
const retiredDataCode = 'LOCAL_RETIRED_D16_DATA_PRESENT';
const retiredModels = RETIRED_ADVANCE_DELIVERY_TABLES;

export async function hasRetiredAdvanceDeliveryTableRows(transaction: Transaction): Promise<boolean> {
  await assertRetiredSqliteTables(
    sequelize, transaction, retiredModels.map(({ table }) => table), invalidSchemaMessage, invalidSchemaCode,
  );
  return false;
}

const sharedProbes = [
  { model: 'SalesOrder', where: retiredBusinessMarker('order_type', RETIRED_ADVANCE_DELIVERY_SALE_TYPES) },
  { model: 'FinanceLog', where: retiredBusinessMarker('ref_type', RETIRED_ADVANCE_DELIVERY_FINANCE_REFS) },
  {
    model: 'StockLog',
    where: {
      [Op.or]: [
        retiredBusinessMarker('ref_type', RETIRED_ADVANCE_DELIVERY_STOCK_REFS),
        retiredBusinessMarker('type', RETIRED_ADVANCE_DELIVERY_STOCK_TYPES),
      ],
    },
  },
];

export async function hasRetiredAdvanceDeliverySharedRows(transaction: Transaction): Promise<boolean> {
  for (const { model, where } of sharedProbes) {
    const rows = await sequelize.models[model].findAll({
      attributes: ['id'],
      where,
      limit: 1,
      raw: true,
      transaction,
      logging: false,
    });
    if (rows.length > 0) return true;
  }
  return false;
}

export async function guardAdvanceDeliveryResetModelNames(
  modelNames: string[],
  transaction: Transaction,
): Promise<string[]> {
  // 旧写入口已退役，沿用原事务锁序；发现旧行时不能借重置清掉。
  if ((await hasRetiredAdvanceDeliveryTableRows(transaction)) || (await hasRetiredAdvanceDeliverySharedRows(transaction))) {
    throw conflict('本机数据包含已退役的先送货结算记录，已拒绝重置', retiredDataCode);
  }
  return modelNames.filter((name) => !retiredModels.some(({ model }) => model === name));
}

export function isAdvanceDeliveryResetRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.statusCode === 409 &&
    (error.code === retiredDataCode || error.code === invalidSchemaCode)
  );
}
