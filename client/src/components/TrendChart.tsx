import { useMemo } from 'react';
import type { SalesTrendItem } from '@/lib/api';
import LazyEChart from './LazyEChart';

interface TrendChartProps {
  data: SalesTrendItem[];
  timeRange: number;
}

const SALES_COLOR = '#003A8C';
const PURCHASE_COLOR = '#0F8B8D';
const PROFIT_COLOR = '#C6924A';

const createLinearGradient = (x: number, y: number, x2: number, y2: number, colorStops: Array<{ offset: number; color: string }>) => ({
  type: 'linear' as const,
  x,
  y,
  x2,
  y2,
  colorStops,
  global: false,
});

export function TrendChart({ data, timeRange }: TrendChartProps) {
  const axisInterval = useMemo(() => {
    if (!data?.length || timeRange <= 14) {
      return 0;
    }

    return Math.max(0, Math.ceil(data.length / 8) - 1);
  }, [data, timeRange]);

  const showSymbol = data.length <= 31;

  const option = useMemo(
    () => ({
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(255, 255, 255, 0.98)',
        borderColor: '#d9e2ec',
        borderWidth: 1,
        textStyle: { color: '#1f1f1f' },
        axisPointer: {
          type: 'line',
          lineStyle: { color: 'rgba(0, 58, 140, 0.16)' },
        },
      },
      legend: {
        data: ['销售额', '采购额', '利润'],
        bottom: 6,
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 18,
        icon: 'circle',
        textStyle: {
          color: '#6f8097',
          fontSize: 11,
        },
      },
      grid: {
        left: 6,
        right: 12,
        top: 22,
        bottom: 42,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: data.map((item) => item.date),
        boundaryGap: false,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#8fa1b5',
          fontSize: 11,
          hideOverlap: true,
          interval: axisInterval,
          margin: 12,
        },
      },
      yAxis: {
        type: 'value',
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#8fa1b5',
          fontSize: 11,
        },
        splitLine: {
          lineStyle: {
            type: 'dashed',
            color: '#edf2fa',
          },
        },
      },
      series: [
        {
          name: '销售额',
          type: 'line',
          smooth: true,
          showSymbol,
          symbol: 'circle',
          symbolSize: 5,
          data: data.map((item) => Number(item.sales || 0)),
          lineStyle: { width: 2.8, color: SALES_COLOR },
          areaStyle: {
            color: createLinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(0, 58, 140, 0.14)' },
              { offset: 1, color: 'rgba(0, 58, 140, 0.02)' },
            ]),
          },
          itemStyle: { color: SALES_COLOR },
          emphasis: { focus: 'series' },
        },
        {
          name: '采购额',
          type: 'line',
          smooth: true,
          showSymbol,
          symbol: 'circle',
          symbolSize: 5,
          data: data.map((item) => Number(item.purchase || 0)),
          lineStyle: { width: 2.2, color: PURCHASE_COLOR },
          areaStyle: {
            color: createLinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(15, 139, 141, 0.16)' },
              { offset: 1, color: 'rgba(15, 139, 141, 0.03)' },
            ]),
          },
          itemStyle: { color: PURCHASE_COLOR },
          emphasis: { focus: 'series' },
        },
        {
          name: '利润',
          type: 'line',
          smooth: true,
          showSymbol,
          symbol: 'circle',
          symbolSize: 4,
          data: data.map((item) => Number(item.profit || 0)),
          lineStyle: { width: 2, color: PROFIT_COLOR, type: 'dashed' },
          itemStyle: { color: PROFIT_COLOR },
          emphasis: { focus: 'series' },
        },
      ],
    }),
    [axisInterval, data, showSymbol],
  );

  return <LazyEChart option={option} style={{ width: '100%', height: '100%' }} loadingText="趋势图加载中..." notMerge lazyUpdate />;
}
