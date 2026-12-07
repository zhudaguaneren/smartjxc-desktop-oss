import { useMemo } from 'react';
import LazyEChart from './LazyEChart';

interface CategoryData {
  name: string;
  total_amount?: string | number;
  value?: number;
}

interface CategoryPieChartProps {
  data: CategoryData[];
}

type PieTooltipParam = {
  name: string;
  value: number | string | Array<number | string>;
  percent?: number;
};

const getPieValue = (value: PieTooltipParam['value']) =>
  Array.isArray(value) ? Number(value[0] || 0) : Number(value || 0);

const COLORS = ['#003A8C', '#0F8B8D', '#C6924A', '#5B8DEF', '#6B7280', '#7AA6A1', '#B8C4D6', '#7B88A1'];

export function CategoryPieChart({ data }: CategoryPieChartProps) {
  const chartData = useMemo(() => {
    const sorted = [...(data || [])]
      .map((item) => ({
        name: item.name,
        value: Number(item.value ?? item.total_amount ?? 0),
      }))
      .sort((left, right) => right.value - left.value);

    return sorted.map((item, index) => ({
      ...item,
      itemStyle: { color: COLORS[index % COLORS.length] },
    }));
  }, [data]);

  const option = useMemo(
    () => ({
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(255, 255, 255, 0.98)',
        borderColor: '#d9e2ec',
        borderWidth: 1,
        textStyle: { color: '#1f1f1f' },
        formatter: (params: PieTooltipParam | PieTooltipParam[]) => {
          const current = Array.isArray(params) ? params[0] : params;
          const value = getPieValue(current.value);
          return `${current.name}<br/>¥${Number(value || 0).toLocaleString()} (${current.percent}%)`;
        },
      },
      series: [
        {
          name: '销售额',
          type: 'pie',
          radius: ['66%', '84%'],
          center: ['50%', '50%'],
          startAngle: 92,
          clockwise: true,
          avoidLabelOverlap: true,
          data: chartData,
          itemStyle: {
            borderRadius: 10,
            borderColor: '#f7fbff',
            borderWidth: 6,
          },
          label: { show: false },
          labelLine: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 5,
            itemStyle: {
              shadowBlur: 14,
              shadowOffsetX: 0,
              shadowColor: 'rgba(15, 23, 42, 0.10)',
            },
          },
        },
      ],
    }),
    [chartData],
  );

  if (!chartData.length) {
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
          borderRadius: 18,
          border: '1px dashed #d9e2ec',
        }}
      >
        <svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="32" cy="32" r="28" stroke="#d9e2ec" strokeWidth="4" />
          <path d="M32 4 A28 28 0 0 1 56.7 46" stroke="#5B8DEF" strokeWidth="4" />
        </svg>
        <p style={{ marginTop: 16, color: '#8fa1b5', fontSize: 14 }}>暂无分类数据</p>
      </div>
    );
  }

  return <LazyEChart option={option} style={{ width: '100%', height: '100%' }} loadingText="分类结构图加载中..." notMerge lazyUpdate />;
}
