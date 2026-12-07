import type { Dayjs } from 'dayjs';
import type { SortOrder } from 'antd/es/table/interface';
import type { stockService } from '../../services/stocks';

type StockQueryParams = NonNullable<Parameters<typeof stockService.queryStocks>[0]>;
type StockLogParams = NonNullable<Parameters<typeof stockService.getLogs>[0]>;
type Pagination = Pick<StockQueryParams, 'page' | 'pageSize'>;

type StockQueryFilters = {
  keyword?: string;
  categoryFilter?: number;
  stockStatus?: string;
  sortField?: string;
  sortOrder?: SortOrder;
};

type StockLogFilters = {
  keyword?: string;
  typeFilter?: string;
  categoryFilter?: number;
  productFilter?: number;
  dateRange?: [Dayjs, Dayjs] | null;
};

// 列表和导出共用筛选规则；仅列表传入分页。
export const buildStockQueryParams = (
  { keyword, categoryFilter, stockStatus, sortField, sortOrder }: StockQueryFilters,
  pagination?: Pagination,
): StockQueryParams => {
  const params: StockQueryParams = { ...pagination };
  if (keyword) params.keyword = keyword;
  if (categoryFilter) params.categoryId = categoryFilter;
  if (stockStatus) params.stockStatus = stockStatus;
  if (sortField) params.sortField = sortField;
  if (sortOrder) params.sortOrder = sortOrder;
  return params;
};

export const buildStockLogParams = (
  { keyword, typeFilter, categoryFilter, productFilter, dateRange }: StockLogFilters,
  pagination?: Pagination,
): StockLogParams => {
  const params: StockLogParams = { ...pagination };
  if (keyword) params.keyword = keyword;
  if (typeFilter) params.type = typeFilter;
  if (categoryFilter) params.categoryId = categoryFilter;
  if (productFilter) params.productId = productFilter;
  if (dateRange && dateRange[0]) params.startDate = dateRange[0].format('YYYY-MM-DD');
  if (dateRange && dateRange[1]) params.endDate = dateRange[1].format('YYYY-MM-DD');
  return params;
};
