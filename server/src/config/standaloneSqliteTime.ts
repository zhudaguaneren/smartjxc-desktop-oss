import { col, fn } from 'sequelize';

/** 业务 SQL 的时间边界统一为带毫秒的 UTC 时间点；DATEONLY 不使用本转换。 */
export const sqliteUtcTimestamp = (column: string) =>
  fn('strftime', '%Y-%m-%dT%H:%M:%fZ', col(column));

export function sqliteUtcIso(value: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  // 物理表的 CURRENT_TIMESTAMP 以 UTC 保存，但省略时区标记。
  const utc = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/u.test(value)
    ? value.replace(' ', 'T') + 'Z'
    : value;
  return new Date(utc).toISOString();
}
