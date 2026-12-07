const compactNumberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

/** 仅图表刻度与窄屏标签缩写；悬浮提示保留调用方的精确金额格式。 */
export function formatCompactChartValue(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude >= 100000000) return `${compactNumberFormatter.format(value / 100000000)}亿`;
  if (magnitude >= 10000) return `${compactNumberFormatter.format(value / 10000)}万`;
  return compactNumberFormatter.format(value);
}
