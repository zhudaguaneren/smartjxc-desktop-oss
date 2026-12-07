import { Op, col, fn, where } from 'sequelize';

const boundaryWhitespace =
  '\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF';

export function retiredBusinessMarker(
  column: 'order_type' | 'ref_type' | 'type',
  markers: readonly string[],
) {
  const trimmed = fn('TRIM', col(column), boundaryWhitespace);
  // 标记集合只含 ASCII。补足 Unicode 单字符折叠到 ASCII 的两种字符。
  const ascii = fn('REPLACE', fn('REPLACE', trimmed, '\u017F', 's'), '\u212A', 'k');
  return where(fn('LOWER', ascii), { [Op.in]: [...markers] });
}
