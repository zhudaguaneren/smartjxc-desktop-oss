import { QueryTypes, type Transaction } from 'sequelize';
import sequelize, { DATABASE_TIMEZONE } from '../config/database';
import { ExactDecimal } from '../config/standaloneSqliteDecimals';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import { badRequest } from '../utils/errors';

type StockAdjustmentListQuery = {
  page?: unknown;
  pageSize?: unknown;
  keyword?: unknown;
  type?: unknown;
  status?: unknown;
  productId?: unknown;
  startDate?: unknown;
  endDate?: unknown;
};

type AdjustmentSummaryRow = {
  id: number | null;
  type: 'profit' | 'loss' | 'damage';
  totalQty: number | string;
  totalAmount: number | string | null;
  amountStatus: 'recorded' | 'unavailable';
  remark: string;
  createdAt: Date | string;
  total: number | string;
};

const pageInteger = (value: unknown, fallback: number, maximum: number): number => {
  if (value === undefined) return fallback;
  const number = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number <= 0 || number > maximum) {
    throw badRequest(`分页参数必须是 1 至 ${maximum} 的整数`);
  }
  return number;
};

const optionalDate = (value: unknown, endOfDay = false): string | null => {
  if (typeof value !== 'string' || !value) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const hasTime = /[T ]\d{2}:\d{2}/.test(value);
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  // 业务日期统一按北京时间，完整时间中的显式偏移仍按请求值处理。
  const timestamp = dateOnly
    ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}${DATABASE_TIMEZONE}`
    : hasTime && !hasTimezone
      ? `${value}${DATABASE_TIMEZONE}`
      : value;
  const date = new Date(timestamp);
  // 原始 SQL 的 Date replacements 不会自动应用 Sequelize 的数据库时区。
  // 统一传 UTC 字符串，在 SQL 中显式转换，避免宿主机时区改变查询边界。
  return Number.isNaN(date.getTime()) ? null : date.toISOString().replace('T', ' ').slice(0, -1);
};

// 先按整单汇总再筛选和分页，商品筛选不能裁掉同一调整单内的其他商品。
// 首行类型、首个非空备注及历史 refId 回退规则与详情接口保持一致。
const adjustmentTypes = "('adjust', 'adjust:profit', 'adjust:loss', 'adjust:damage')";
const utcSqlFormat = "'%Y-%m-%dT%H:%M:%fZ'";

const adjustmentListSql = (sqlite: boolean) => {
  const binary = (expression: string) =>
    sqlite ? `${expression} COLLATE BINARY` : `CAST(${expression} AS BINARY)`;
  const tag = (value: string) => `${sqlite ? '' : 'BINARY '}'${value}'`;
  const date = (parameter: string) =>
    sqlite
      ? `strftime(${utcSqlFormat}, ${parameter})`
      : `CONVERT_TZ(${parameter}, '+00:00', :databaseTimezone)`;
  const keyword = (expression: string) =>
    sqlite
      ? `instr(${expression}, :keyword)`
      : `LOCATE(${binary(':keyword')}, ${binary(expression)})`;
  return `
WITH adjustment_lines AS (
  SELECT sl.id, CASE WHEN sl.ref_id > 0 THEN sl.ref_id ELSE sl.id END AS batch_id,
    sl.product_id, sl.quantity, sl.ref_type, sl.remark,
    ${sqlite ? `strftime(${utcSqlFormat}, sl.created_at) AS created_at` : 'sl.created_at'},
    sl.cost_price_snapshot, sl.amount_snapshot
  FROM stock_logs sl
  WHERE sl.type = 'adjust'
    AND sl.ref_type IN ${adjustmentTypes}
), ranked_lines AS (
  SELECT adjustment_lines.*,
    ROW_NUMBER() OVER (
      PARTITION BY batch_id ORDER BY created_at DESC, id DESC
    ) AS header_position,
    ROW_NUMBER() OVER (
      PARTITION BY batch_id
      ORDER BY CASE WHEN ${sqlite ? 'LENGTH' : 'CHAR_LENGTH'}(COALESCE(remark, '')) > 0 THEN 0 ELSE 1 END,
        created_at DESC, id DESC
    ) AS remark_position
  FROM adjustment_lines
), batches AS (
  SELECT batch_id AS id,
    MAX(CASE WHEN header_position = 1 THEN
      CASE ${binary('ref_type')}
        WHEN ${tag('adjust:profit')} THEN 'profit'
        WHEN ${tag('adjust:loss')} THEN 'loss'
        WHEN ${tag('adjust:damage')} THEN 'damage'
        ELSE CASE WHEN quantity >= 0 THEN 'profit' ELSE 'loss' END
      END
    END) AS type,
    SUM(ABS(quantity)) AS totalQty,
    CASE WHEN COUNT(cost_price_snapshot) = COUNT(*) AND COUNT(amount_snapshot) = COUNT(*)
      THEN ${sqlite ? 'NULL' : 'SUM(amount_snapshot)'} ELSE NULL END AS totalAmount,
    CASE WHEN COUNT(cost_price_snapshot) = COUNT(*) AND COUNT(amount_snapshot) = COUNT(*)
      THEN 'recorded' ELSE 'unavailable' END AS amountStatus,
    MAX(CASE WHEN remark_position = 1 THEN COALESCE(remark, '') END) AS remark,
    MAX(created_at) AS createdAt,
    MAX(CASE WHEN header_position = 1 THEN id END) AS latestLogId,
    MAX(CASE WHEN product_id = :productId THEN 1 ELSE 0 END) AS matchesProduct
  FROM ranked_lines
  GROUP BY batch_id
), filtered AS (
  SELECT * FROM batches
  WHERE (:type = '' OR ${binary('type')} = ${binary(':type')})
    AND (:status = '' OR ${binary(':status')} = ${tag('confirmed')})
    AND (:productId = 0 OR matchesProduct = 1)
    AND (:keyword = ''
      OR ${keyword(sqlite ? "'ADJ' || id" : "CONCAT('ADJ', id)")} > 0
      OR ${keyword('remark')} > 0)
    AND (:startDate IS NULL OR createdAt >= ${date(':startDate')})
    AND (:endDate IS NULL OR createdAt <= ${date(':endDate')})
), paged AS (
  SELECT * FROM filtered
  ORDER BY createdAt DESC, latestLogId DESC
  LIMIT :limit OFFSET :offset
)
SELECT paged.id, paged.type, paged.totalQty, paged.totalAmount, paged.amountStatus,
  paged.remark,
  ${sqlite ? 'paged.createdAt' : "DATE_FORMAT(CONVERT_TZ(paged.createdAt, :databaseTimezone, '+00:00'),\n    '%Y-%m-%dT%H:%i:%s.%fZ')"} AS createdAt,
  totals.total
FROM (SELECT COUNT(*) AS total FROM filtered) totals
LEFT JOIN paged ON 1 = 1
ORDER BY paged.createdAt DESC, paged.latestLogId DESC
`;
};

async function fillSqliteBatchAmounts(rows: AdjustmentSummaryRow[], transaction: Transaction) {
  const ids = rows.flatMap((row) =>
    row.id !== null && row.amountStatus === 'recorded' ? [row.id] : [],
  );
  if (!ids.length) return;
  const totals = new Map(ids.map((id) => [id, new ExactDecimal(0)]));
  const batch = 'CASE WHEN ref_id > 0 THEN ref_id ELSE id END';
  let lastId = 0;
  for (;;) {
    const lines = await sequelize.query<{ id: number; batchId: number; amount: string }>(
      `SELECT id, ${batch} AS batchId, amount_snapshot AS amount FROM stock_logs
       WHERE type = 'adjust' AND ref_type IN ${adjustmentTypes}
       AND id > :lastId AND (${batch}) IN (:ids) ORDER BY id ASC LIMIT 500`,
      { replacements: { lastId, ids }, type: QueryTypes.SELECT, transaction },
    );
    for (const line of lines) {
      const total = totals.get(line.batchId);
      if (!total) throw new Error('SQLite 调整金额记录不属于已分页批次');
      totals.set(line.batchId, total.plus(line.amount));
    }
    if (lines.length < 500) break;
    lastId = lines[lines.length - 1].id;
  }
  for (const row of rows) {
    if (row.id !== null) row.totalAmount = totals.get(row.id)?.toFixed(2) ?? null;
  }
}

export const listStockAdjustments = async (query: StockAdjustmentListQuery) => {
  const page = pageInteger(query.page, 1, Number.MAX_SAFE_INTEGER);
  const pageSize = pageInteger(query.pageSize, 20, 200);
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) throw badRequest('分页偏移量超出允许范围');
  const productId = typeof query.productId === 'string' ? Number(query.productId) : 0;
  const sqlite = getBoundStandaloneSqliteSequelize() === sequelize;
  const read = (transaction?: Transaction) =>
    sequelize.query<AdjustmentSummaryRow>(adjustmentListSql(sqlite), {
      ...(transaction ? { transaction } : {}),
      type: QueryTypes.SELECT,
      replacements: {
        type: typeof query.type === 'string' ? query.type : '',
        status: typeof query.status === 'string' ? query.status : '',
        keyword: typeof query.keyword === 'string' ? query.keyword.trim() : '',
        productId: Number.isFinite(productId) ? productId : 0,
        startDate: optionalDate(query.startDate),
        endDate: optionalDate(query.endDate, true),
        databaseTimezone: DATABASE_TIMEZONE,
        limit: pageSize,
        offset,
      },
    });
  const rows = sqlite
    ? await sequelize.transaction({ readOnly: true }, async (transaction) => {
        const result = await read(transaction);
        await fillSqliteBatchAmounts(result, transaction);
        return result;
      })
    : await read();
  return {
    list: rows
      .filter((row) => row.id !== null)
      .map((row) => ({
        id: Number(row.id),
        adjustNo: `ADJ${row.id}`,
        type: row.type,
        totalQty: Number(row.totalQty),
        totalAmount: row.totalAmount === null ? null : String(row.totalAmount),
        amountStatus: row.amountStatus,
        status: 'confirmed' as const,
        remark: row.remark,
        createdAt: new Date(row.createdAt).toISOString(),
      })),
    total: Number(rows[0]?.total || 0),
    page,
    pageSize,
  };
};
