import request, { getJson, postJson, type ApiResponse } from './api';

export interface ApiAccessKey {
  id: number;
  userId: number;
  name: string;
  scopes: string[];
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  invalidated: boolean;
}

export interface ApiAccessMeta {
  scopes: { key: string; label: string }[];
  basePath: string;
  openApiPath: string;
}

export interface CreateApiAccessKeyInput {
  name: string;
  scopes: string[];
  expiresInDays: number;
}

export interface OpenApiDocument {
  openapi: string;
  servers?: { url: string; description?: string }[];
  [key: string]: unknown;
}

export const apiAccessService = {
  getMeta: () => getJson<ApiResponse<ApiAccessMeta>>('/api-access/meta', { silentError: true }),
  getKeys: () => getJson<ApiResponse<ApiAccessKey[]>>('/api-access/keys', { silentError: true }),
  createKey: (input: CreateApiAccessKeyInput) =>
    postJson<ApiResponse<{ key: ApiAccessKey; token: string }>>('/api-access/keys', input, { silentError: true }),
  revokeKey: (id: number): Promise<ApiResponse> =>
    request.delete(`/api-access/keys/${id}`, { silentError: true }),
  deleteKeyRecord: (id: number): Promise<ApiResponse> =>
    request.delete(`/api-access/keys/${id}/record`, { silentError: true }),
  getOpenApi: () => getJson<OpenApiDocument>('/open/v1/openapi.json', { silentError: true }),
};
