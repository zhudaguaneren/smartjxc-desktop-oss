import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Select, Spin, Empty, Space, Tag } from 'antd';
import type { SelectProps } from 'antd';
import { productService, type Product } from '../../services/products';
import { clientLogger } from '../../utils/logger';

type ProductSelectOption = {
  label: React.ReactNode;
  value: number;
  product: Product;
};

interface ProductSelectProps
  extends Omit<SelectProps<number, ProductSelectOption>, 'options' | 'onSearch' | 'onChange'> {
  onChange?: (productId: number | undefined, product: Product | null) => void;
  onProductSelect?: (product: Product) => void;
  debounceTimeout?: number;
}

// 自定义防抖 Hook
function useDebounce<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  delay: number,
): (...args: TArgs) => void {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const debouncedFn = useCallback(
    (...args: TArgs) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        fn(...args);
      }, delay);
    },
    [fn, delay]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return debouncedFn;
}

const ProductSelect: React.FC<ProductSelectProps> = ({
  onChange,
  onProductSelect,
  debounceTimeout = 300,
  placeholder = '输入商品名称/编码/拼音搜索',
  ...props
}) => {
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<ProductSelectOption[]>([]);
  const fetchRef = useRef(0);

  // 搜索商品
  const searchProducts = useCallback(async (keyword: string) => {
    fetchRef.current += 1;
    const fetchId = fetchRef.current;

    if (!keyword) {
      setOptions([]);
      return;
    }

    setLoading(true);
    try {
      const res = await productService.searchProducts(keyword);
      if (fetchId !== fetchRef.current) return;

      if (res.success && res.data) {
        const newOptions = res.data.map((product) => ({
          label: (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Space>
                <span style={{ fontWeight: 500 }}>{product.code}</span>
                <span>{product.name}</span>
                {product.spec && <Tag color="blue" style={{ marginLeft: 4 }}>{product.spec}</Tag>}
              </Space>
              <Space>
                <span style={{ color: '#999', fontSize: 12 }}>
                  库存: {product.stockQty ?? 0}
                  {product.unit ?? ''}
                </span>
                <span style={{ color: '#52c41a' }}>
                  ¥{(product.salePrice ?? product.price).toFixed(2)}
                </span>
              </Space>
            </div>
          ),
          value: product.id,
          product,
        }));
        setOptions(newOptions);
      } else {
        setOptions([]);
      }
    } catch (error) {
      clientLogger.error('搜索商品失败:', error);
      setOptions([]);
    } finally {
      if (fetchId === fetchRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const debouncedSearch = useDebounce(searchProducts, debounceTimeout);

  const handleChange: NonNullable<SelectProps<number, ProductSelectOption>['onChange']> = (
    value,
    option,
  ) => {
    const selectedOption = Array.isArray(option) ? option[0] : option;
    if (onChange) {
      const product = selectedOption?.product || null;
      onChange(value as number | undefined, product);
    }
    if (onProductSelect && selectedOption?.product) {
      onProductSelect(selectedOption.product);
    }
  };

  return (
    <Select
      showSearch
      filterOption={false}
      onSearch={debouncedSearch}
      onChange={handleChange}
      placeholder={placeholder}
      notFoundContent={
        loading ? (
          <Spin size="small" />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到商品" />
        )
      }
      options={options}
      allowClear
      style={{ width: '100%' }}
      dropdownStyle={{ minWidth: 400 }}
      {...props}
    />
  );
};

export default ProductSelect;
