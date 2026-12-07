import type { AxiosRequestConfig } from 'axios';
import request from '../utils/request';

export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
}

export interface ListResponse<T> {
  list: T[];
  total: number;
  page?: number;
  pageSize?: number;
}

export type ApiRecord = Record<string, unknown>;

type BlobRequestConfig = Omit<AxiosRequestConfig, 'params' | 'responseType'> & {
  params?: ApiRecord;
};

type JsonRequestConfig = Omit<AxiosRequestConfig, 'params'> & {
  params?: ApiRecord;
};

export const unwrapApiResponse = <T>(response: ApiResponse<T>, fallbackMessage: string): T => {
  if (response.success && response.data !== undefined) {
    return response.data;
  }

  throw new Error(response.message || fallbackMessage);
};

export const getJson = <T>(url: string, config?: JsonRequestConfig): Promise<T> =>
  request.get(url, config) as Promise<T>;

export const postJson = <T, D = unknown>(
  url: string,
  data?: D,
  config?: AxiosRequestConfig<D>,
): Promise<T> => request.post(url, data, config) as Promise<T>;

export const putJson = <T, D = unknown>(
  url: string,
  data?: D,
  config?: AxiosRequestConfig<D>,
): Promise<T> => request.put(url, data, config) as Promise<T>;

export const getBlob = (url: string, config?: BlobRequestConfig): Promise<Blob> =>
  request.get(url, { ...config, responseType: 'blob' }) as Promise<Blob>;

export const postMultipart = <T>(
  url: string,
  data: FormData,
  config?: AxiosRequestConfig<FormData>,
): Promise<T> => request.post(url, data, config) as Promise<T>;

export default request;
