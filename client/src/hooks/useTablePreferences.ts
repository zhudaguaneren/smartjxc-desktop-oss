import { useState } from 'react';
import type { TableProps } from 'antd';
import { useUserStore } from '../stores/userStore';
import {
  LIST_PAGE_SIZES,
  readListPreferences,
  writeListPreferences,
  sanitizeListView,
} from '../lib/listPreferences';
import { clientLogger } from '../utils/logger';

const getStorage = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
};

export function useTablePreferences(list: string, fallbackPageSize = 50) {
  const userId = useUserStore((state) => state.user?.id);
  const [cache, setCache] = useState(() => ({
    userId,
    list,
    value: readListPreferences(getStorage(), userId, list),
  }));
  const saved =
    cache.userId === userId && cache.list === list
      ? cache.value
      : readListPreferences(getStorage(), userId, list);
  const rememberPageSize = (pageSize: number) => {
    if (!LIST_PAGE_SIZES.includes(pageSize)) return;
    try {
      writeListPreferences(getStorage(), userId, list, { pageSize });
    } catch (error) {
      clientLogger.error('保存列表分页偏好失败:', error);
    }
  };
  const saveDefaultView = (search: string | undefined) => {
    const defaultView =
      search === undefined ? undefined : sanitizeListView(search);
    writeListPreferences(getStorage(), userId, list, { defaultView });
    setCache({
      userId,
      list,
      value: readListPreferences(getStorage(), userId, list),
    });
  };
  return {
    defaultPageSize: saved.pageSize || fallbackPageSize,
    stickyHeader: { offsetHeader: 0 } as TableProps<unknown>['sticky'],
    rememberPageSize,
    defaultView: saved.defaultView,
    saveDefaultView,
  };
}
