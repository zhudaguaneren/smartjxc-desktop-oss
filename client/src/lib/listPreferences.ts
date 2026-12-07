import type { StorageLike } from './storageKeys';

export const LIST_PAGE_SIZES = [10, 20, 50, 100];
export interface ListPreferences {
  pageSize?: number;
  defaultView?: string;
}
const preferenceKey = (userId: number, list: string) =>
  `smartjxc-list-preferences-v1:${userId}:${list}`;

export function readListPreferences(
  storage: StorageLike,
  userId: number | undefined,
  list: string,
): ListPreferences {
  if (!userId) return {};
  try {
    const parsed = JSON.parse(
      storage?.getItem(preferenceKey(userId, list)) || '{}',
    );
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return {};
    return {
      pageSize: LIST_PAGE_SIZES.includes(parsed.pageSize)
        ? parsed.pageSize
        : undefined,
      defaultView:
        typeof parsed.defaultView === 'string'
          ? sanitizeListView(parsed.defaultView)
          : undefined,
    };
  } catch {
    return {};
  }
}

export function writeListPreferences(
  storage: StorageLike,
  userId: number | undefined,
  list: string,
  patch: ListPreferences,
) {
  if (!storage || !userId) throw new Error('无法保存列表偏好');
  const current = readListPreferences(storage, userId, list);
  storage.setItem(
    preferenceKey(userId, list),
    JSON.stringify({ ...current, ...patch }),
  );
}

// 默认视图只保留筛选条件，不携带页码或其他跳转参数。
export function sanitizeListView(search: string) {
  const input = new URLSearchParams(search);
  const output = new URLSearchParams();
  for (const key of [
    'keyword',
    'status',
    'customerId',
    'supplierId',
    'startDate',
    'endDate',
  ]) {
    const value = input.get(key);
    if (value) output.set(key, value);
  }
  return output.toString();
}

export function resolveListInitialParams(search: string, defaultView?: string) {
  return new URLSearchParams(search || defaultView || '');
}
