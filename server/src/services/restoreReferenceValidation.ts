type Row = Record<string, unknown>;
type Data = Record<string, unknown>;
type Result = { ok: true } | { ok: false; reason: string };

export const RESTORE_REFERENCE_BUCKETS = [
  'customers',
  'users',
  'products',
  'salesOrders',
  'advanceDeliveryOrders',
  'advanceDeliveryItems',
  'customerSettlementOrders',
  'customerSettlementItems',
] as const;

const id = (value: unknown) =>
  (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) > 0;

const indexBackupRecords = (key: string, value: unknown): Map<number, Row> => {
  const records = value ?? [];
  if (!Array.isArray(records)) throw new Error(`${key} 必须为数组`);
  const rows = new Map<number, Row>();
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record) || !id(record.id)) {
      throw new Error(`${key} 记录 ID 无效`);
    }
    const rowId = Number(record.id);
    if (rows.has(rowId)) throw new Error(`${key} 记录 ID 重复`);
    rows.set(rowId, record as Row);
  }
  return rows;
};

export function validateRestoreReferenceBuckets(data: Data): Result {
  try {
    for (const key of RESTORE_REFERENCE_BUCKETS) indexBackupRecords(key, data[key]);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: `备份引用数据校验失败：${error instanceof Error ? error.message : '数据格式不正确'}`,
    };
  }
}
