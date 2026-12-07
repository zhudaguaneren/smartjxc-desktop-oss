export type QuantityBounds = {
  min?: number;
  max?: number;
};

type QuantityStepInput = QuantityBounds & {
  value?: number;
  step: number;
  direction: 'increment' | 'decrement';
};

const countDecimalPlaces = (value: number): number => {
  if (!Number.isFinite(value)) {
    return 0;
  }

  const [, decimals = ''] = String(value).split('.');
  return decimals.length;
};

const normalizePrecision = (value: number, step: number): number => {
  const precision = Math.max(countDecimalPlaces(value), countDecimalPlaces(step));
  return Number(value.toFixed(precision));
};

export const clampQuantity = (value: number, { min, max }: QuantityBounds): number => {
  let nextValue = value;
  if (min !== undefined && nextValue < min) {
    nextValue = min;
  }
  if (max !== undefined && nextValue > max) {
    nextValue = max;
  }
  return nextValue;
};

export const getNextQuantity = ({
  value,
  step,
  direction,
  min,
  max,
}: QuantityStepInput): number => {
  const currentValue = value || 0;
  const delta = direction === 'increment' ? step : -step;
  const nextValue = normalizePrecision(currentValue + delta, step);
  return clampQuantity(nextValue, { min, max });
};

export const isDecrementDisabled = ({
  value,
  min,
  disabled,
}: {
  value: number;
  min: number;
  disabled: boolean;
}): boolean => disabled || value <= min;

export const isIncrementDisabled = ({
  value,
  max,
  disabled,
}: {
  value: number;
  max?: number;
  disabled: boolean;
}): boolean => disabled || (max !== undefined && value >= max);

export const isPresetDisabled = ({
  preset,
  max,
  disabled,
}: {
  preset: number;
  max?: number;
  disabled: boolean;
}): boolean => disabled || (max !== undefined && preset > max);
