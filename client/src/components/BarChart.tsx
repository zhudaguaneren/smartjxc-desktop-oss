import { useMemo } from 'react';
import LazyEChart from './LazyEChart';
import { formatCompactChartValue } from './barChartPresentation';

interface BarChartProps {
  data: { name: string; value: number }[];
  title?: string;
  color?: string;
  height?: number;
  valueFormatter?: (value: number) => string;
}

type EChartValue = number | string | Array<number | string>;
type AxisTooltipParam = {
  name: string;
  marker?: string;
  value: EChartValue;
};
type LabelTooltipParam = {
  value: EChartValue;
};

const getNumericChartValue = (value: EChartValue) =>
  Array.isArray(value) ? Number(value[0] || 0) : Number(value || 0);

const adjustColorBrightness = (hex: string, percent: number) => {
  const sanitized = hex.replace('#', '');
  const normalized = sanitized.length === 3 ? sanitized.split('').map((char) => char + char).join('') : sanitized;

  if (normalized.length !== 6) {
    return hex;
  }

  const channels = normalized.match(/.{2}/g);
  if (!channels) {
    return hex;
  }

  const adjusted = channels
    .map((channel) => {
      const base = Number.parseInt(channel, 16);
      const delta = Math.round((255 * percent) / 100);
      const next = Math.max(0, Math.min(255, base + delta));
      return next.toString(16).padStart(2, '0');
    })
    .join('');

  return `#${adjusted}`;
};

const mixHexColors = (first: string, second: string, ratio: number) => {
  const parseHex = (value: string) => {
    const sanitized = value.replace('#', '');
    const normalized = sanitized.length === 3 ? sanitized.split('').map((char) => char + char).join('') : sanitized;
    const channels = normalized.match(/.{2}/g);
    if (!channels) {
      return [0, 0, 0];
    }
    return channels.map((channel) => Number.parseInt(channel, 16));
  };

  const [redA, greenA, blueA] = parseHex(first);
  const [redB, greenB, blueB] = parseHex(second);
  const clampRatio = Math.max(0, Math.min(1, ratio));

  const toHex = (value: number) => Math.round(value).toString(16).padStart(2, '0');

  return `#${toHex(redA + (redB - redA) * clampRatio)}${toHex(greenA + (greenB - greenA) * clampRatio)}${toHex(blueA + (blueB - blueA) * clampRatio)}`;
};

const createLinearGradient = (x: number, y: number, x2: number, y2: number, colorStops: Array<{ offset: number; color: string }>) => ({
  type: 'linear' as const,
  x,
  y,
  x2,
  y2,
  colorStops,
  global: false,
});

export function BarChart({
  data,
  title,
  color = '#003A8C',
  height = 300,
  valueFormatter = (value) => value.toString(),
}: BarChartProps) {
  const chartData = useMemo(() => [...(data || [])].reverse(), [data]);

  const rankedColors = useMemo(() => {
    const mutedTail = mixHexColors(color, '#D7E0EA', 0.72);
    const sortedValues = [...chartData].map((item) => item.value).sort((left, right) => right - left);

    return chartData.map((item) => {
      const rank = sortedValues.findIndex((value) => value === item.value);
      const depth = rank <= 0 ? 0 : rank === 1 ? 0.16 : rank === 2 ? 0.3 : Math.min(0.78, 0.42 + rank * 0.08);
      return {
        start: mixHexColors(color, mutedTail, depth * 0.68),
        end: mixHexColors(adjustColorBrightness(color, 14), mutedTail, depth),
      };
    });
  }, [chartData, color]);

  const option = useMemo(
    () => ({
      title: title
        ? {
            text: title,
            left: 'center',
            textStyle: { fontSize: 13, fontWeight: 500, color: '#6f8097' },
          }
        : undefined,
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(255, 255, 255, 0.98)',
        borderColor: '#d9e2ec',
        borderWidth: 1,
        textStyle: { color: '#1f1f1f' },
        formatter: (params: AxisTooltipParam | AxisTooltipParam[]) => {
          const current = Array.isArray(params) ? params[0] : params;
          const value = getNumericChartValue(current.value);
          return `${current.name}<br/>${current.marker} ${valueFormatter(Number(value || 0))}`;
        },
      },
      grid: {
        top: title ? 42 : 12,
        left: 8,
        right: 84,
        bottom: 8,
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#65748a',
          fontSize: 12,
          hideOverlap: true,
          formatter: formatCompactChartValue,
        },
        splitLine: {
          lineStyle: { type: 'dashed', color: '#edf2fa' },
        },
      },
      yAxis: {
        type: 'category',
        data: chartData.map((item) => item.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          width: 118,
          overflow: 'truncate',
          interval: 0,
          color: '#44556b',
          fontSize: 12,
        },
      },
      series: [
        {
          type: 'bar',
          data: chartData.map((item, index) => {
            const tone = rankedColors[index] || { start: color, end: adjustColorBrightness(color, 14) };
            return {
              value: item.value,
              itemStyle: {
                borderRadius: [0, 5, 5, 0],
                color: createLinearGradient(0, 0, 1, 0, [
                  { offset: 0, color: tone.start },
                  { offset: 1, color: tone.end },
                ]),
              },
            };
          }),
          label: {
            show: true,
            position: 'right',
            color: '#5f7188',
            fontSize: 12,
            formatter: (params: LabelTooltipParam) => {
              const value = getNumericChartValue(params.value);
              return valueFormatter(Number(value || 0));
            },
          },
          barWidth: '50%',
        },
      ],
      media: [
        {
          query: { maxWidth: 420 },
          option: {
            grid: { right: 62 },
            xAxis: { splitNumber: 2 },
            yAxis: { axisLabel: { width: 84 } },
            series: [{
              label: {
                formatter: (params: LabelTooltipParam) => formatCompactChartValue(getNumericChartValue(params.value)),
              },
            }],
          },
        },
        {
          query: { minWidth: 421 },
          option: {
            grid: { right: 84 },
            xAxis: { splitNumber: 4 },
            yAxis: { axisLabel: { width: 118 } },
            series: [{
              label: {
                formatter: (params: LabelTooltipParam) => valueFormatter(getNumericChartValue(params.value)),
              },
            }],
          },
        },
      ],
    }),
    [chartData, color, rankedColors, title, valueFormatter],
  );

  if (!data || data.length === 0) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f7fbff',
          borderRadius: 12,
          border: '1px dashed #d9e2ec',
        }}
      >
        <svg width="80" height="80" viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect x="10" y="45" width="12" height="25" rx="2" fill="#d9e2ec" />
          <rect x="26" y="30" width="12" height="40" rx="2" fill="#5B8DEF" />
          <rect x="42" y="20" width="12" height="50" rx="2" fill="#d9e2ec" />
          <rect x="58" y="35" width="12" height="35" rx="2" fill="#0F8B8D" />
          <circle cx="60" cy="15" r="8" fill="#f4f8fc" stroke="#C6924A" strokeWidth="2" />
          <path
            d="M58 15L60 17L64 13"
            stroke="#6f8097"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <p
          style={{
            marginTop: 16,
            color: '#6f8097',
            fontSize: 14,
            fontWeight: 500,
          }}
        >
          暂无数据
        </p>
        <p
          style={{
            marginTop: 4,
            color: '#8fa1b5',
            fontSize: 12,
          }}
        >
          该时间段内没有相关记录
        </p>
      </div>
    );
  }

  return <LazyEChart option={option} style={{ width: '100%', height }} loadingText="柱状图加载中..." notMerge lazyUpdate />;
}
