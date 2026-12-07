/** 未配置时沿用服务器默认端口；显式 0 交由操作系统分配。 */
export function parseServerPort(value: string | undefined): number {
  if (value === undefined) return 3000;
  if (!/^\d+$/.test(value)) {
    throw new Error('PORT 必须是 0–65535 范围内的十进制整数字符串');
  }
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port > 65535) {
    throw new Error('PORT 必须是 0–65535 范围内的十进制整数字符串');
  }
  return port;
}
