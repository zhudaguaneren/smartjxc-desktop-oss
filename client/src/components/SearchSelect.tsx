import React, { useMemo, useRef, useState, useCallback } from 'react';
import { Select, Spin } from 'antd';
import type { SelectProps } from 'antd/es/select';

type SearchSelectOption = {
    value: string | number;
    label: React.ReactNode;
};

export interface SearchSelectProps<ValueType = SearchSelectOption>
    extends Omit<SelectProps<ValueType | ValueType[]>, 'options' | 'children'> {
    fetchOptions: (search: string) => Promise<ValueType[]>;
    debounceTimeout?: number;
}

const SearchSelect = <ValueType extends SearchSelectOption = SearchSelectOption>({
    fetchOptions,
    debounceTimeout = 300,
    ...props
}: SearchSelectProps<ValueType>) => {
    const [fetching, setFetching] = useState(false);
    const [options, setOptions] = useState<ValueType[]>([]);
    const fetchRef = useRef(0);

    const loadOptions = useCallback((value: string) => {
        fetchRef.current += 1;
        const fetchId = fetchRef.current;
        setFetching(true);

        fetchOptions(value).then((newOptions) => {
            if (fetchId !== fetchRef.current) {
                return;
            }
            setOptions(newOptions);
            setFetching(false);
        });
    }, [fetchOptions]);

    const debounceFetcher = useMemo(() => {
        let timeout: ReturnType<typeof setTimeout>;
        return (value: string) => {
            clearTimeout(timeout);
            timeout = setTimeout(() => loadOptions(value), debounceTimeout);
        }
    }, [loadOptions, debounceTimeout]);

    const handleFocus = () => {
        // Load initial options on focus if none loaded
        if (options.length === 0) {
            loadOptions('');
        }
    };

    return (
        <Select
            showSearch
            filterOption={false}
            onSearch={debounceFetcher}
            onFocus={handleFocus}
            notFoundContent={fetching ? <Spin size="small" /> : '无数据，请输入关键字搜索'}
            {...props}
            options={options}
        />
    );
}

export default SearchSelect;
