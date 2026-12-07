import React from 'react';
import NumberFlow from '@number-flow/react';
import { useInterfaceMotion } from '../../hooks/useInterfaceMotion';

interface AnimatedNumberProps {
  value: number | string;
  precision?: number;
  prefix?: string;
}

/** 动效只用于汇总指标；金额精度、千分位与最终数值保持一致。 */
export function AnimatedNumber({ value, precision = 2, prefix = '¥' }: AnimatedNumberProps) {
  const reduceMotion = useInterfaceMotion();
  const numericValue = Number(value);

  return (
    <NumberFlow
      className="workspace-number"
      value={Number.isFinite(numericValue) ? numericValue : 0}
      locales="zh-CN"
      prefix={prefix}
      format={{ minimumFractionDigits: precision, maximumFractionDigits: precision }}
      animated={!reduceMotion}
      transformTiming={{ duration: 360, easing: 'ease-out' }}
      spinTiming={{ duration: 360, easing: 'ease-out' }}
      opacityTiming={{ duration: 160, easing: 'ease-out' }}
    />
  );
}
