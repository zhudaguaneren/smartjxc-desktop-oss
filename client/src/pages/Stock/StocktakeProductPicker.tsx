import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Button,
  Checkbox,
  Input,
  Space,
  Table,
  TreeSelect,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { SearchOutlined } from "@ant-design/icons";
import { MAX_STOCKTAKE_ITEMS } from "@shared/contracts/stocktake";
import { stocktakeService } from "../../services/stocktakes";
import type {
  StocktakeProductCategory,
  StocktakeProductOption,
  StocktakeProductQuery,
} from "../../services/stocktakes";
import { unwrapApiResponse } from "../../services/api";

type ProductRow = StocktakeProductOption & { unavailable?: boolean };
type Filters = Pick<
  StocktakeProductQuery,
  "keyword" | "categoryId" | "stockOnly"
>;
interface Props {
  value?: number[];
  onChange?: (ids: number[]) => void;
  disabled?: boolean;
  active?: boolean;
  onBusyChange?: (busy: boolean) => void;
  id?: string;
}
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "商品加载失败，请重试";

export default function StocktakeProductPicker({
  value = [],
  onChange,
  disabled = false,
  active = true,
  onBusyChange,
  id,
}: Props) {
  const [keyword, setKeyword] = useState("");
  const [filters, setFilters] = useState<Filters>({});
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [error, setError] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [categories, setCategories] = useState<StocktakeProductCategory[]>([]);
  const [reload, setReload] = useState(0);
  const cache = useRef(new Map<number, StocktakeProductOption>());
  const listSequence = useRef(0);
  const bulkSequence = useRef(0);
  const categorySequence = useRef(0);
  const bulkLock = useRef(false);
  const onBusyRef = useRef(onBusyChange);
  useEffect(() => {
    onBusyRef.current = onBusyChange;
  }, [onBusyChange]);
  useEffect(() => {
    if (!active) {
      bulkSequence.current += 1;
      bulkLock.current = false;
      setBulkBusy(false);
      onBusyRef.current?.(false);
    }
    return () => {
      listSequence.current += 1;
      categorySequence.current += 1;
      bulkSequence.current += 1;
      bulkLock.current = false;
      onBusyRef.current?.(false);
    };
  }, [active]);

  const loadCategories = useCallback(async () => {
    const sequence = ++categorySequence.current;
    setCategoryError("");
    try {
      const result = unwrapApiResponse(
        await stocktakeService.productCategories(),
        "加载商品分类失败",
      );
      if (sequence === categorySequence.current) setCategories(result);
    } catch (caught) {
      if (sequence === categorySequence.current)
        setCategoryError(errorText(caught));
    }
  }, []);
  useEffect(() => {
    if (active) void loadCategories();
  }, [active, loadCategories]);

  const selectedKey = selectedOnly ? value.join(",") : "";
  useEffect(() => {
    if (!active) return;
    const sequence = ++listSequence.current;
    const selectedIds = selectedKey ? selectedKey.split(",").map(Number) : [];
    const currentIds = selectedIds.slice(
      (page - 1) * pageSize,
      page * pageSize,
    );
    setLoading(true);
    setError("");
    const load = async () => {
      if (selectedOnly && currentIds.length === 0) {
        setRows([]);
        setTotal(selectedIds.length);
        setLoading(false);
        if (page > 1)
          setPage(Math.max(1, Math.ceil(selectedIds.length / pageSize)));
        return;
      }
      try {
        const result = unwrapApiResponse(
          await stocktakeService.productOptions(
            selectedOnly
              ? { ids: currentIds.join(","), page: 1, pageSize: 100 }
              : { ...filters, page, pageSize },
          ),
          "加载盘点商品失败",
        );
        if (sequence !== listSequence.current) return;
        for (const row of result.items) cache.current.set(row.id, row);
        if (selectedOnly) {
          const returned = new Map(result.items.map((row) => [row.id, row]));
          setRows(
            currentIds.map(
              (productId) =>
                returned.get(productId) || {
                  id: productId,
                  code: "—",
                  name: `商品 #${productId}`,
                  unit: null,
                  stockQty: 0,
                  categoryId: null,
                  categoryName: null,
                  ...cache.current.get(productId),
                  unavailable: true,
                },
            ),
          );
          setTotal(selectedIds.length);
        } else {
          setRows(result.items);
          setTotal(result.total);
        }
      } catch (caught) {
        if (sequence === listSequence.current) {
          setRows([]);
          setTotal(selectedOnly ? selectedIds.length : 0);
          setError(errorText(caught));
        }
      } finally {
        if (sequence === listSequence.current) setLoading(false);
      }
    };
    void load();
    return () => {
      listSequence.current += 1;
    };
  }, [active, filters, page, pageSize, selectedOnly, selectedKey, reload]);

  const blocked = disabled || bulkBusy || !active;
  const selected = useMemo(() => new Set(value), [value]);
  const applySelection = (next: number[]) => {
    if (next.length > MAX_STOCKTAKE_ITEMS) {
      setError(
        `选择后将超过 ${MAX_STOCKTAKE_ITEMS} 项，请缩小范围或取消部分已选商品。`,
      );
      return;
    }
    setError("");
    onChange?.(next);
  };
  const chooseRow = (row: ProductRow, checked: boolean) => {
    const next = new Set(value);
    if (checked && !row.unavailable) next.add(row.id);
    else next.delete(row.id);
    applySelection([...next]);
  };
  const pageSelectedCount = rows.filter((row) => selected.has(row.id)).length;
  const choosePage = (checked: boolean) => {
    const next = new Set(value);
    rows.forEach((row) => {
      if (checked && !row.unavailable) next.add(row.id);
      else next.delete(row.id);
    });
    applySelection([...next]);
  };
  const chooseAllResults = async () => {
    if (blocked || loading || bulkLock.current) return;
    bulkLock.current = true;
    const sequence = ++bulkSequence.current;
    setBulkBusy(true);
    setError("");
    onBusyRef.current?.(true);
    try {
      const result = unwrapApiResponse(
        await stocktakeService.productSelection(filters),
        "批量选择商品失败",
      );
      if (sequence !== bulkSequence.current) return;
      applySelection([...new Set([...value, ...result.productIds])]);
    } catch (caught) {
      if (sequence === bulkSequence.current) setError(errorText(caught));
    } finally {
      if (sequence === bulkSequence.current) {
        bulkLock.current = false;
        setBulkBusy(false);
        onBusyRef.current?.(false);
      }
    }
  };
  const changeFilters = (patch: Filters) => {
    listSequence.current += 1;
    setLoading(true);
    setPage(1);
    setFilters((current) => ({ ...current, ...patch }));
  };
  const columns: ColumnsType<ProductRow> = [
    { title: "商品编码", dataIndex: "code", width: 140 },
    {
      title: "商品名称",
      dataIndex: "name",
      width: 230,
      render: (name: string, row) => (
        <>
          <div>{name}</div>
          {row.unavailable && (
            <Typography.Text type="danger">已不可盘点，请移除</Typography.Text>
          )}
        </>
      ),
    },
    {
      title: "分类",
      dataIndex: "categoryName",
      width: 140,
      render: (name: string | null) => name || "未分类",
    },
    {
      title: "当前库存",
      dataIndex: "stockQty",
      width: 110,
      align: "right",
      render: (qty: number, row) => (row.unavailable ? "—" : qty),
    },
    {
      title: "单位",
      dataIndex: "unit",
      width: 75,
      render: (unit: string | null) => unit || "—",
    },
  ];

  return (
    <Space
      id={id}
      direction="vertical"
      size={12}
      style={{ width: "100%", minWidth: 0 }}
    >
      <Typography.Text type="secondary">
        仅显示启用且未被其他进行中盘点占用的商品。选择父分类时包含其子分类，单次最多{" "}
        {MAX_STOCKTAKE_ITEMS} 项。
      </Typography.Text>
      {!selectedOnly && (
        <Space wrap>
          <Input
            aria-label="搜索盘点商品"
            placeholder="商品名称或编码"
            prefix={<SearchOutlined />}
            allowClear
            value={keyword}
            disabled={blocked}
            onChange={(event) => setKeyword(event.target.value)}
            onPressEnter={() =>
              changeFilters({ keyword: keyword.trim() || undefined })
            }
            style={{ width: 220, maxWidth: "100%" }}
          />
          <TreeSelect
            aria-label="商品分类"
            placeholder="全部分类（含子分类）"
            allowClear
            showSearch
            treeNodeFilterProp="title"
            disabled={blocked}
            style={{ width: 220, maxWidth: "100%" }}
            value={filters.categoryId}
            treeDataSimpleMode={{ id: "id", pId: "parentId", rootPId: 0 }}
            treeData={categories.map((category) => ({
              ...category,
              parentId: category.parentId === null ? 0 : category.parentId,
              value: category.id,
              title: category.name,
            }))}
            onChange={(categoryId) => changeFilters({ categoryId })}
          />
          <Checkbox
            checked={Boolean(filters.stockOnly)}
            disabled={blocked}
            onChange={(event) =>
              changeFilters({ stockOnly: event.target.checked || undefined })
            }
          >
            仅有库存
          </Checkbox>
          <Button
            disabled={blocked}
            onClick={() =>
              changeFilters({ keyword: keyword.trim() || undefined })
            }
          >
            查询商品
          </Button>
        </Space>
      )}
      {categoryError && (
        <Alert
          type="warning"
          showIcon
          message={categoryError}
          action={
            <Button
              size="small"
              disabled={blocked}
              onClick={() => void loadCategories()}
            >
              重试分类
            </Button>
          }
        />
      )}
      <Space wrap style={{ justifyContent: "space-between", width: "100%" }}>
        <Space wrap>
          <Typography.Text strong aria-live="polite">
            已选 {value.length} 项
          </Typography.Text>
          <Checkbox
            checked={selectedOnly}
            disabled={blocked}
            onChange={(event) => {
              listSequence.current += 1;
              setLoading(true);
              setSelectedOnly(event.target.checked);
              setPage(1);
            }}
          >
            仅看已选
          </Checkbox>
          <Button
            size="small"
            disabled={blocked || value.length === 0}
            onClick={() => applySelection([])}
          >
            清空已选
          </Button>
        </Space>
        {!selectedOnly && (
          <Button
            type="primary"
            ghost
            loading={bulkBusy}
            disabled={blocked || loading || total === 0}
            onClick={() => void chooseAllResults()}
          >
            选择全部筛选结果（{total} 项）
          </Button>
        )}
      </Space>
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button
              size="small"
              disabled={blocked}
              onClick={() => setReload((current) => current + 1)}
            >
              重试加载
            </Button>
          }
        />
      )}
      <Table<ProductRow>
        size="small"
        rowKey="id"
        dataSource={rows}
        columns={columns}
        loading={loading}
        scroll={{ x: 750, y: 340 }}
        locale={{
          emptyText: selectedOnly
            ? "还未选择商品"
            : "暂无可盘点商品，请调整筛选条件",
        }}
        rowSelection={{
          selectedRowKeys: value,
          preserveSelectedRowKeys: true,
          onSelect: chooseRow,
          columnWidth: 48,
          columnTitle: (
            <Checkbox
              aria-label="选择当前页"
              checked={rows.length > 0 && pageSelectedCount === rows.length}
              indeterminate={
                pageSelectedCount > 0 && pageSelectedCount < rows.length
              }
              disabled={blocked || loading || rows.length === 0}
              onChange={(event) => choosePage(event.target.checked)}
            />
          ),
          getCheckboxProps: (row) => ({
            disabled: blocked || loading,
            "aria-label": `选择${row.name}`,
          }),
        }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          pageSizeOptions: [20, 50, 100],
          showTotal: (count) =>
            selectedOnly ? `共 ${count} 项已选` : `共 ${count} 项可选`,
          onChange: (nextPage, nextSize) => {
            listSequence.current += 1;
            setLoading(true);
            setPage(nextPage);
            setPageSize(nextSize);
          },
        }}
      />
    </Space>
  );
}
