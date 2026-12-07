import { Op, type Transaction } from 'sequelize';
import sequelize from '../config/database';
import { ApiError, conflict } from '../utils/errors';
import {
  RETIRED_COMPREHENSIVE_ORDER_AND_FUND_FINANCE_REFS,
  RETIRED_COMPREHENSIVE_ORDER_AND_FUND_SALE_TYPES,
  RETIRED_COMPREHENSIVE_ORDER_AND_FUND_STOCK_REFS,
} from './backupRestoreConfig';
import { RETIRED_COMPREHENSIVE_ORDER_AND_FUND_TABLES } from './retiredBusinessTablePolicy';
import { retiredBusinessMarker } from './retiredBusinessMarker';
import { assertRetiredSqliteTables } from './retiredSqliteTables';

const invalidSchemaCode = 'LOCAL_RETIRED_D19_SCHEMA_INVALID';
const invalidSchemaMessage = '本机综合订单或客户机动费的退役迁移状态不完整，已拒绝操作';
const retiredDataCode = 'LOCAL_RETIRED_D19_DATA_PRESENT';
const retiredModelNames = new Set<string>(RETIRED_COMPREHENSIVE_ORDER_AND_FUND_TABLES.map(({ model }) => model));
const tableNames = RETIRED_COMPREHENSIVE_ORDER_AND_FUND_TABLES.map(({ table }) => table);

export async function hasRetiredComprehensiveOrderAndFundTableRows(transaction: Transaction): Promise<boolean> {
  await assertRetiredSqliteTables(sequelize, transaction, tableNames, invalidSchemaMessage, invalidSchemaCode);
  return false;
}

const sharedResetProbes = [
  {
    model: 'SalesOrder',
    where: {
      [Op.or]: [
        { comprehensiveOrderId: { [Op.ne]: null } },
        retiredBusinessMarker('order_type', RETIRED_COMPREHENSIVE_ORDER_AND_FUND_SALE_TYPES),
      ],
    },
  },
  { model: 'FinanceLog', where: retiredBusinessMarker('ref_type', RETIRED_COMPREHENSIVE_ORDER_AND_FUND_FINANCE_REFS) },
  { model: 'StockLog', where: retiredBusinessMarker('ref_type', RETIRED_COMPREHENSIVE_ORDER_AND_FUND_STOCK_REFS) },
];

export async function guardComprehensiveOrderAndFundResetModelNames(
  modelNames: string[],
  transaction: Transaction,
): Promise<string[]> {
  await assertRetiredSqliteTables(sequelize, transaction, tableNames, invalidSchemaMessage, invalidSchemaCode);
  for (const { model, where } of sharedResetProbes) {
    const rows = await sequelize.models[model].findAll({
      attributes: ['id'], where, limit: 1, raw: true, transaction, logging: false,
    });
    if (rows.length > 0) {
      throw conflict('本机数据包含已退役的综合订单或客户机动费记录，已拒绝重置', retiredDataCode);
    }
  }
  return modelNames.filter((name) => !retiredModelNames.has(name));
}

export function isComprehensiveOrderAndFundResetRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.statusCode === 409 &&
    (error.code === retiredDataCode || error.code === invalidSchemaCode)
  );
}
