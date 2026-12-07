import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Select, Spin, Empty } from 'antd';
import type { SelectProps } from 'antd';
import {
  resolveSearchSelectOptions,
  shouldFetchOptionsForSearch,
  shouldRequestInitialOptionsOnOpen,
} from './searchSelectBehavior';
import { clientLogger } from '../../utils/logger';

export interface SearchSelectOption<TData = unknown> {
  label: React.ReactNode;
  value: number | string;
  data?: TData;
}

const EMPTY_OPTIONS: SearchSelectOption<never>[] = [];

interface SearchSelectProps<
  TData = unknown,
  TValue extends number | string = number | string,
> extends Omit<
    SelectProps<TValue, SearchSelectOption<TData>>,
    'options' | 'onSearch' | 'onChange'
  > {
  fetchOptions: (keyword: string) => Promise<Array<SearchSelectOption<TData>>>;
  onChange?: (value: TValue | undefined, option: SearchSelectOption<TData> | null) => void;
  debounceTimeout?: number;
  initialOptions?: Array<SearchSelectOption<TData>>;
  fetchOnEmptySearch?: boolean;
}

// 自定义防抖函数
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

const SearchSelect = <
  TData = unknown,
  TValue extends number | string = number | string,
>({
  fetchOptions,
  onChange,
  onOpenChange,
  debounceTimeout = 300,
  initialOptions = EMPTY_OPTIONS as SearchSelectOption<TData>[],
  fetchOnEmptySearch = false,
  placeholder = '请输入关键词搜索',
  ...props
}: SearchSelectProps<TData, TValue>) => {
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<Array<SearchSelectOption<TData>>>(initialOptions);
  const searchTextRef = useRef('');
  const fetchRef = useRef(0);

  useEffect(() => {
    setOptions(initialOptions);
  }, [initialOptions]);

  useEffect(() => () => {
    fetchRef.current += 1;
  }, []);

  useEffect(() => {
    if (props.disabled) {
      fetchRef.current += 1;
      setLoading(false);
    }
  }, [props.disabled]);

  const handleSearch = useCallback(
    async (nextSearchText: string, fetchId: number) => {
      if (fetchId !== fetchRef.current) return;

      if (!shouldFetchOptionsForSearch(nextSearchText, fetchOnEmptySearch)) {
        setOptions(initialOptions);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const newOptions = await fetchOptions(nextSearchText);
        if (fetchId === fetchRef.current) {
          setOptions(resolveSearchSelectOptions(newOptions, initialOptions));
        }
      } catch (error) {
        if (fetchId === fetchRef.current) {
          clientLogger.error('搜索失败:', error);
          setOptions(resolveSearchSelectOptions(null, initialOptions));
        }
      } finally {
        if (fetchId === fetchRef.current) {
          setLoading(false);
        }
      }
    },
    [fetchOnEmptySearch, fetchOptions, initialOptions]
  );

  const debouncedSearch = useDebounce(handleSearch, debounceTimeout);

  const handleSearchInput = useCallback((nextSearchText: string) => {
    // 输入即失效旧请求，防抖只延迟新请求，不能延迟旧结果的隔离。
    const fetchId = ++fetchRef.current;
    searchTextRef.current = nextSearchText;
    setOptions(initialOptions);
    setLoading(shouldFetchOptionsForSearch(nextSearchText, fetchOnEmptySearch));
    debouncedSearch(nextSearchText, fetchId);
  }, [debouncedSearch, fetchOnEmptySearch, initialOptions]);

  const handleOpenChange = useCallback((open: boolean) => {
    onOpenChange?.(open);

    if (!open) {
      fetchRef.current += 1;
      searchTextRef.current = '';
      setLoading(false);
      return;
    }

    // 输入事件可能同时打开下拉，必须读取当前输入而不是上一帧的状态。
    if (shouldRequestInitialOptionsOnOpen({ open, fetchOnEmptySearch, searchText: searchTextRef.current })) {
      setOptions(initialOptions);
      void handleSearch('', ++fetchRef.current);
    }
  }, [fetchOnEmptySearch, handleSearch, initialOptions, onOpenChange]);

  const handleChange: NonNullable<
    SelectProps<TValue, SearchSelectOption<TData>>['onChange']
  > = (value, option) => {
    if (onChange) {
      const selectedOption = Array.isArray(option) ? option[0] : option;
      onChange(value as TValue | undefined, selectedOption ?? null);
    }
  };

  return (
    <Select
      {...props}
      showSearch
      filterOption={false}
      onSearch={handleSearchInput}
      onChange={handleChange}
      onOpenChange={handleOpenChange}
      placeholder={placeholder}
      notFoundContent={
        loading ? (
          <Spin size="small" />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" />
        )
      }
      options={options}
      allowClear
    />
  );
};

export default SearchSelect;
