import { Suspense, useMemo } from 'react';
import type { ComponentProps, CSSProperties } from 'react';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import './LazyEChart.css';

const ReactEChartRuntime = lazyWithRetry(() => import('echarts-for-react'), 'echarts-for-react');

type ReactEChartsProps = ComponentProps<(typeof import('echarts-for-react'))['default']>;

interface LazyEChartProps extends ReactEChartsProps {
  loadingText?: string;
}

export default function LazyEChart({
  className,
  style,
  loadingText = '图表组件加载中...',
  ...props
}: LazyEChartProps) {
  const mergedStyle = useMemo<CSSProperties>(() => {
    const nextStyle: CSSProperties = {
      width: '100%',
      ...style,
    };

    if (nextStyle.height == null && nextStyle.minHeight == null) {
      nextStyle.minHeight = 220;
      nextStyle.height = 220;
    }

    if (nextStyle.height == null && nextStyle.minHeight != null) {
      nextStyle.height = nextStyle.minHeight;
    }

    return nextStyle;
  }, [style]);

  const mergedClassName = ['lazy-echart', className].filter(Boolean).join(' ');

  return (
    <Suspense fallback={
      <div className={`${mergedClassName} lazy-echart--loading`} style={mergedStyle} aria-busy="true">
        <div className="lazy-echart__grid" />
        <div className="lazy-echart__bars" aria-hidden="true">
          <span className="lazy-echart__bar lazy-echart__bar--1" />
          <span className="lazy-echart__bar lazy-echart__bar--2" />
          <span className="lazy-echart__bar lazy-echart__bar--3" />
          <span className="lazy-echart__bar lazy-echart__bar--4" />
        </div>
        <div className="lazy-echart__meta">
          <span className="lazy-echart__badge">Charts</span>
          <span className="lazy-echart__text">{loadingText}</span>
        </div>
      </div>
    }>
      <ReactEChartRuntime {...props} className={mergedClassName} style={mergedStyle} />
    </Suspense>
  );
}
