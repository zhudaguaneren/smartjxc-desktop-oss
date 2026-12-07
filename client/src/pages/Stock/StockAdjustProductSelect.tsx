import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Select, Space, Spin } from 'antd';
import { productService, type Product } from '../../services/products';
import { unwrapApiResponse } from '../../services/api';

interface Props {
  value?: Product;
  excludedIds: number[];
  disabled: boolean;
  label: string;
  onChange: (product: Product | undefined) => void;
}

/** 查询完整商品范围，迟到响应不能覆盖新查询，已选商品始终保留名称。 */
export default function StockAdjustProductSelect({ value, excludedIds, disabled, label, onChange }: Props) {
  const [rows, setRows] = useState<Product[]>([]);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const query = useRef('');
  useEffect(() => () => {
    sequence.current += 1;
    clearTimeout(timer.current);
  }, []);

  const load = async (search: string, nextPage: number) => {
    const current = ++sequence.current;
    pending.current = true;
    setLoading(true);
    setError('');
    try {
      const result = unwrapApiResponse(await productService.getProducts({
        keyword: search || undefined, page: nextPage, pageSize: 20,
      }), '商品查询失败');
      if (current !== sequence.current) return;
      setRows(previous => nextPage === 1 ? result.list : [...new Map([...previous, ...result.list].map(row => [row.id, row])).values()]);
      setPage(nextPage);
      setTotal(result.total);
    } catch (caught) {
      if (current === sequence.current) setError(caught instanceof Error ? caught.message : '商品查询失败');
    } finally {
      if (current === sequence.current) {
        pending.current = false;
        setLoading(false);
      }
    }
  };
  const search = (next: string) => {
    query.current = next;
    setKeyword(next);
    sequence.current += 1;
    pending.current = false;
    clearTimeout(timer.current);
    setRows([]);
    setPage(0);
    setTotal(0);
    setLoading(true);
    setError('');
    timer.current = setTimeout(() => { void load(next, 1); }, 250);
  };
  const options = [...new Map([...rows, ...(value ? [value] : [])].map(product => [product.id, product])).values()];
  return (
    <Select
      aria-label={label}
      disabled={disabled}
      value={value?.id}
      style={{ width: '100%' }}
      placeholder="搜索商品名称或编码"
      showSearch
      allowClear
      filterOption={false}
      searchValue={keyword}
      onSearch={search}
      onOpenChange={open => {
        if (open && page === 0 && !pending.current) {
          clearTimeout(timer.current);
          void load(query.current, 1);
        }
      }}
      onChange={id => onChange(options.find(product => product.id === id))}
      options={options.map(product => ({
        value: product.id,
        label: `${product.code} - ${product.name}`,
        disabled: excludedIds.includes(product.id),
      }))}
      notFoundContent={loading ? <Spin size="small" /> : error ? '商品加载失败，请重试' : '未找到商品'}
      popupRender={menu => (
        <>
          {menu}
          <Space direction="vertical" style={{ width: '100%', padding: 8 }} onMouseDown={event => event.preventDefault()}>
            {error && <Alert type="error" message={error} showIcon />}
            {(error || rows.length < total) && (
              <Button block loading={loading} disabled={disabled} onClick={() => {
                if (!pending.current) void load(query.current, page + 1);
              }}>
                {error ? '重试商品查询' : '加载更多商品'}
              </Button>
            )}
          </Space>
        </>
      )}
    />
  );
}
