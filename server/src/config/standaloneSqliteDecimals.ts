import Decimal from 'decimal.js';
import { cast, col, fn, type Model, type ModelStatic, type Sequelize } from 'sequelize';

export const ExactDecimal = Decimal.clone({ precision: 40 });
const maxNumericAmount = new ExactDecimal('9999999999.99');
const plainDecimal = /^[+-]?\d+(?:\.\d+)?$/u;

/** 用于已确认是 DECIMAL(12,2) 的采销单头字段，其分值可精确存入 SQLite INTEGER。 */
export const sqliteOrderAmountCents = (
  column: 'SalesOrder.total_amount' | 'PurchaseOrder.total_amount',
) => cast(fn('REPLACE', col(column), '.', ''), 'INTEGER');

function fixedText(value: unknown, precision: number, scale: number): string | null {
  if (value === null) return null;
  if (
    (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') ||
    !plainDecimal.test(String(value))
  ) {
    throw new Error('SQLite 金额要求十进制值');
  }
  const decimal = new ExactDecimal(String(value));
  if (typeof value === 'number' && decimal.abs().gt(maxNumericAmount)) {
    throw new Error('SQLite 大额金额必须使用十进制字符串');
  }
  if (
    decimal.decimalPlaces() > scale ||
    decimal.abs().gte(ExactDecimal.pow(10, precision - scale))
  ) {
    throw new Error('SQLite 金额超出字段精度');
  }
  return decimal.isZero() ? new ExactDecimal(0).toFixed(scale) : decimal.toFixed(scale);
}

export function attachStandaloneSqliteDecimalCodec(sequelize: Sequelize): void {
  sequelize.addHook('afterDefine', (model) => {
    const attributes = (model as ModelStatic<Model>).getAttributes();
    for (const attribute of Object.values(attributes)) {
      const type = attribute.type;
      if (typeof type !== 'object' || type.key !== 'DECIMAL') continue;
      const match = /^DECIMAL\((\d+),(\d+)\)$/u.exec(type.toSql());
      if (!match) throw new Error('SQLite DECIMAL 字段必须显式声明精度与尺度');
      const precision = Number(match[1]);
      const scale = Number(match[2]);
      // 同时覆盖绑定参数及批量语句的字面量，避免整数或浮点路径绕过 TEXT。
      Object.assign(type, {
        escape: true,
        stringify: (value: unknown) => fixedText(value, precision, scale),
      });
    }
  });
}
