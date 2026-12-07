import request from '../utils/request';
import {
  DEFAULT_USER_PREFERENCES,
  resolveUserPreferences,
  type UserPreferenceOverrides,
  type UserPreferences,
} from '../lib/userPreferencesCore';

export { DEFAULT_USER_PREFERENCES, resolveUserPreferences };
export type { UserPreferenceOverrides, UserPreferences };

export interface UserPreferenceBundle {
  systemDefaults: UserPreferences;
  userOverrides: UserPreferenceOverrides;
  resolvedPreferences: UserPreferences;
}

export interface UserPreferenceResponse {
  success: boolean;
  message?: string;
  data?: UserPreferenceBundle;
}

export async function fetchUserPreferences(): Promise<UserPreferenceResponse> {
  return request.get('/user-preferences');
}

export async function updateUserPreferences(
  userOverrides: UserPreferenceOverrides,
): Promise<UserPreferenceResponse> {
  return request.put('/user-preferences', { userOverrides });
}

export async function resetUserPreferences(): Promise<UserPreferenceResponse> {
  return request.post('/user-preferences/reset');
}
