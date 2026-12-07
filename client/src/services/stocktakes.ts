import type {
  CreateStocktakeInput,
  SaveStocktakeInput,
  StocktakeDto,
  StocktakeListResult,
  StocktakeStatus,
} from "@shared/contracts/stocktake";
import type { ApiResponse } from "./api";
import request from "../utils/request";

export type StocktakeAction =
  | "submit"
  | "confirm"
  | "reject"
  | "cancel"
  | "refresh";
export interface StocktakeProduct {
  id: number;
  code: string;
  name: string;
  unit: string | null;
  stockQty: number;
}

export interface StocktakeProductOption extends StocktakeProduct {
  categoryId: number | null;
  categoryName: string | null;
}
export interface StocktakeProductQuery {
  keyword?: string;
  categoryId?: number;
  stockOnly?: boolean;
  page?: number;
  pageSize?: number;
  ids?: string;
}
export interface StocktakeProductCategory {
  id: number;
  name: string;
  parentId: number | null;
}
export const stocktakeService = {
  productOptions(
    params: StocktakeProductQuery,
  ): Promise<
    ApiResponse<{
      items: StocktakeProductOption[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    return request.get("/stocktakes/product-options", { params });
  },
  productSelection(
    params: Pick<StocktakeProductQuery, "keyword" | "categoryId" | "stockOnly">,
  ): Promise<ApiResponse<{ productIds: number[]; total: number }>> {
    return request.get("/stocktakes/product-selection", { params });
  },
  productCategories(): Promise<ApiResponse<StocktakeProductCategory[]>> {
    return request.get("/stocktakes/product-categories");
  },
  list(params: {
    page: number;
    pageSize: number;
    keyword?: string;
    status?: StocktakeStatus;
  }): Promise<ApiResponse<StocktakeListResult>> {
    return request.get("/stocktakes", { params });
  },
  detail(id: number): Promise<ApiResponse<StocktakeDto>> {
    return request.get(`/stocktakes/${id}`);
  },
  searchProducts(keyword: string): Promise<ApiResponse<StocktakeProduct[]>> {
    return request.get("/stocktakes/products", { params: { keyword } });
  },
  create(input: CreateStocktakeInput): Promise<ApiResponse<StocktakeDto>> {
    return request.post("/stocktakes", input);
  },
  save(
    id: number,
    input: SaveStocktakeInput,
  ): Promise<ApiResponse<StocktakeDto>> {
    return request.put(`/stocktakes/${id}`, input);
  },
  act(
    id: number,
    action: StocktakeAction,
    input: { version: number; reason?: string },
  ): Promise<ApiResponse<StocktakeDto>> {
    return request.post(`/stocktakes/${id}/${action}`, input);
  },
};
