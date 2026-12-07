import type { ApiResponse } from './api';
import request from '../utils/request';

export type SystemConfigValue =
  | string
  | number
  | boolean
  | Record<string, unknown>
  | unknown[]
  | null;

export interface SystemConfigItem {
  key: string;
  value: SystemConfigValue;
  type: 'string' | 'number' | 'boolean' | 'json';
  description: string;
}

export type SystemConfigMap = Record<string, SystemConfigItem>;
export type SystemConfigResponse = ApiResponse<SystemConfigMap>;

export async function fetchSystemConfigs(): Promise<SystemConfigResponse> {
  return request.get('/settings');
}

export async function updateSystemConfigs(
  configs: SystemConfigItem[]
): Promise<SystemConfigResponse> {
  return request.put('/settings', { configs });
}

export type SettingsResetScope = 'basic' | 'params' | 'print' | 'all';

export async function resetSystemConfigs(scope: SettingsResetScope, confirmAll = false): Promise<SystemConfigResponse> {
  return request.post('/settings/reset', { scope, confirmAll });
}
