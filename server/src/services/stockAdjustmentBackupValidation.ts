import Decimal from 'decimal.js';
import { isDeepStrictEqual } from 'node:util';
import { isStockAdjustmentReceipt } from './stockAdjustmentRules';

type Row = Record<string, unknown>;
type Validation = { ok: true } | { ok: false; reason: string };
const fail = (reason: string): Validation => ({ ok: false, reason: `库存调整备份${reason}` });
const isRow = (value: unknown): value is Row =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isId = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const isIntegerValue = (value: unknown) =>
  (typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value))) &&
  Number.isSafeInteger(Number(value));
const parseResult = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};
const adjustmentTypes = ['adjust', 'adjust:profit', 'adjust:loss', 'adjust:damage'];
const isAdjustment = (row: Row) =>
  row.type === 'adjust' && adjustmentTypes.includes(String(row.refType));
const batchId = (row: Row) => (Number(row.refId) > 0 ? Number(row.refId) : Number(row.id));
const money = (value: unknown, maximum: string): Decimal | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  try {
    const number = new Decimal(value);
    return number.isFinite() && number.gte(0) && number.decimalPlaces() <= 2 && number.lte(maximum)
      ? number
      : null;
  } catch {
    return null;
  }
};

export const validateStockAdjustmentBackupRecords = (input: {
  stockLogs: unknown;
  stockAdjustmentRequests: unknown;
  users: unknown;
}): Validation => {
  if (
    !Array.isArray(input.stockLogs) ||
    !Array.isArray(input.stockAdjustmentRequests) ||
    !Array.isArray(input.users)
  )
    return fail('数据格式不正确');
  const userIds = new Set(input.users.filter(isRow).map((row) => Number(row.id)));
  const batches = new Map<number, Row[]>();
  for (const row of input.stockLogs) {
    if (!isRow(row)) return fail('库存流水格式不正确');
    const hasCost = row.costPriceSnapshot != null;
    const hasAmount = row.amountSnapshot != null;
    if (hasCost !== hasAmount) return fail('成本与金额快照必须同时存在或同时为空');
    if (hasCost) {
      const cost = money(row.costPriceSnapshot, '9999999999.99');
      const amount = money(row.amountSnapshot, '9999999999999999999999.99');
      if (
        !cost ||
        !amount ||
        !isIntegerValue(row.quantity) ||
        !cost.mul(Math.abs(Number(row.quantity))).equals(amount)
      )
        return fail('成本快照与数量、金额不一致');
      if (isAdjustment(row)) {
        const before = Number(row.beforeQty);
        const after = Number(row.afterQty);
        const quantity = Number(row.quantity);
        if (
          !isIntegerValue(row.beforeQty) ||
          before < 0 ||
          before > 2147483647 ||
          !isIntegerValue(row.afterQty) ||
          after < 0 ||
          after > 2147483647 ||
          quantity === 0 ||
          quantity < -2147483648 ||
          quantity > 2147483647 ||
          before + quantity !== after
        )
          return fail('调整流水的变动前后库存与数量不守恒');
      }
    }
    if (isAdjustment(row)) {
      const rows = batches.get(batchId(row)) ?? [];
      rows.push(row);
      batches.set(batchId(row), rows);
    }
  }
  const ids = new Set<number>();
  const scopes = new Set<string>();
  for (const row of input.stockAdjustmentRequests) {
    if (!isRow(row)) return fail('请求回执格式不正确');
    const result = parseResult(row.resultJson);
    const scope = JSON.stringify([Number(row.createdBy), row.idempotencyKey]);
    if (
      !isId(row.id) ||
      !isId(row.createdBy) ||
      !userIds.has(Number(row.createdBy)) ||
      typeof row.idempotencyKey !== 'string' ||
      !/^[\x21-\x7e]{1,128}$/.test(row.idempotencyKey) ||
      typeof row.requestHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(row.requestHash) ||
      !isStockAdjustmentReceipt(result) ||
      ids.has(Number(row.id)) ||
      scopes.has(scope)
    )
      return fail('请求字段、用户、唯一键或回执不正确');
    ids.add(Number(row.id));
    scopes.add(scope);
    const logs = batches.get(result.batchRefId);
    if (
      !logs?.length ||
      logs.some(
        (log) =>
          Number(log.userId) !== Number(row.createdBy) ||
          log.refType !== `adjust:${result.type}` ||
          log.amountSnapshot == null ||
          log.costPriceSnapshot == null,
      )
    )
      return fail('回执引用的调整流水缺失或不一致');
    const totalQty = logs.reduce((sum, log) => sum + Math.abs(Number(log.quantity)), 0);
    const totalAmount = logs.reduce(
      (sum, log) => sum.plus(String(log.amountSnapshot)),
      new Decimal(0),
    );
    if (result.totalQty !== totalQty || !totalAmount.equals(result.totalAmount))
      return fail('回执汇总与调整流水不一致');
  }
  return { ok: true };
};

const logIdentity = (row: Row) => ({
  productId: Number(row.productId),
  userId: Number(row.userId),
  type: row.type,
  refType: row.refType,
  refId: Number(row.refId),
  quantity: Number(row.quantity),
  beforeQty: Number(row.beforeQty),
  afterQty: Number(row.afterQty),
  cost:
    row.costPriceSnapshot == null ? null : new Decimal(String(row.costPriceSnapshot)).toFixed(2),
  amount: row.amountSnapshot == null ? null : new Decimal(String(row.amountSnapshot)).toFixed(2),
});

export const validateStockAdjustmentMergeRecords = (
  incoming: { stockLogs: Row[]; requests: Row[] },
  existing: { stockLogs: Row[]; requests: Row[] },
): Validation => {
  const existingLogs = new Map(existing.stockLogs.map((row) => [Number(row.id), row]));
  for (const row of incoming.stockLogs) {
    const current = existingLogs.get(Number(row.id));
    if (
      current &&
      (isAdjustment(row) || isAdjustment(current)) &&
      !isDeepStrictEqual(logIdentity(row), logIdentity(current))
    )
      return fail('调整流水与现有记录冲突，不能合并恢复');
  }
  const scope = (row: Row) => JSON.stringify([Number(row.createdBy), row.idempotencyKey]);
  const byId = new Map(existing.requests.map((row) => [Number(row.id), row]));
  const byScope = new Map(existing.requests.map((row) => [scope(row), row]));
  for (const row of incoming.requests) {
    const idMatch = byId.get(Number(row.id)),
      scopeMatch = byScope.get(scope(row));
    if (!idMatch && !scopeMatch) continue;
    if (
      !idMatch ||
      !scopeMatch ||
      Number(scopeMatch.id) !== Number(row.id) ||
      scope(idMatch) !== scope(row) ||
      idMatch.requestHash !== row.requestHash ||
      !isDeepStrictEqual(parseResult(idMatch.resultJson), parseResult(row.resultJson))
    )
      return fail('幂等回执与现有请求冲突，不能合并恢复');
  }
  return { ok: true };
};
