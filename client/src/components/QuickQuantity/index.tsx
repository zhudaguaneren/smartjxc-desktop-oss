import React from 'react';
import { Space, Button, InputNumber } from 'antd';
import { Minus, Plus } from 'lucide-react';
import {
  clampQuantity,
  getNextQuantity,
  isDecrementDisabled,
  isIncrementDisabled,
  isPresetDisabled,
} from './quickQuantityBehavior';

interface QuickQuantityProps {
  value?: number;
  onChange?: (value: number) => void;
  presets?: number[];
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  showPresets?: boolean;
}

const QuickQuantity: React.FC<QuickQuantityProps> = ({
  value = 1,
  onChange,
  presets = [1, 5, 10, 20, 50],
  min = 1,
  max,
  step = 1,
  disabled = false,
  showPresets = true,
}) => {
  const handleChange = (newValue: number | null) => {
    if (newValue !== null && onChange) {
      onChange(clampQuantity(newValue, { min, max }));
    }
  };

  const handleIncrement = () => {
    handleChange(getNextQuantity({ value, step, min, max, direction: 'increment' }));
  };

  const handleDecrement = () => {
    handleChange(getNextQuantity({ value, step, min, max, direction: 'decrement' }));
  };

  const handlePresetClick = (presetValue: number) => {
    handleChange(presetValue);
  };

  return (
    <Space direction="vertical" size={8} style={{ width: '100%' }}>
      <Space.Compact style={{ width: '100%' }}>
        <Button
          icon={<Minus size={16} />}
          onClick={handleDecrement}
          disabled={isDecrementDisabled({ value, min, disabled })}
        />
        <InputNumber
          value={value}
          onChange={handleChange}
          min={min}
          max={max}
          disabled={disabled}
          style={{ flex: 1, textAlign: 'center' }}
          controls={false}
        />
        <Button
          icon={<Plus size={16} />}
          onClick={handleIncrement}
          disabled={isIncrementDisabled({ value, max, disabled })}
        />
      </Space.Compact>
      
      {showPresets && (
        <Space wrap size={4}>
          {presets.map((preset) => (
            <Button
              key={preset}
              size="small"
              type={value === preset ? 'primary' : 'default'}
              onClick={() => handlePresetClick(preset)}
              disabled={isPresetDisabled({ preset, max, disabled })}
            >
              {preset}
            </Button>
          ))}
        </Space>
      )}
    </Space>
  );
};

export default QuickQuantity;
