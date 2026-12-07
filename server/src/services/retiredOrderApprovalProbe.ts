import { type Transaction } from 'sequelize';
import sequelize from '../config/database';
import { ApiError, conflict } from '../utils/errors';
import { assertRetiredSqliteTables } from './retiredSqliteTables';

const invalidSchemaCode = 'LOCAL_RETIRED_ORDER_APPROVAL_SCHEMA_INVALID';
const invalidSchemaMessage = '本机订单审批的退役迁移状态不完整，已拒绝操作';
const retiredDataCode = 'LOCAL_RETIRED_ORDER_APPROVAL_DATA_PRESENT';
const tableName = 'approval_logs';
export async function hasRetiredOrderApprovalRows(transaction: Transaction): Promise<boolean> {
  await assertRetiredSqliteTables(sequelize, transaction, [tableName], invalidSchemaMessage, invalidSchemaCode);
  return false;
}

export async function guardOrderApprovalResetModelNames(
  modelNames: string[],
  transaction: Transaction,
): Promise<string[]> {
  if (await hasRetiredOrderApprovalRows(transaction)) {
    throw conflict('本机数据包含已退役的订单审批记录，已拒绝重置', retiredDataCode);
  }
  return modelNames.filter((name) => name !== 'ApprovalLog');
}

export function isOrderApprovalResetRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.statusCode === 409 &&
    (error.code === retiredDataCode || error.code === invalidSchemaCode)
  );
}
