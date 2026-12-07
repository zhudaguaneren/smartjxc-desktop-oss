import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { getSessionRevision, subscribeSessionChange } from '../../lib/sessionBoundary';
import { categoryService, type Category } from '../../services/categories';
import { message } from 'antd';

type CategoryScope = { enabled: boolean; revision: number };

/** 分类独立恢复，重试只更新选项，不回填或重置商品表单。 */
export const useProductCategories = (enabled = true) => {
  const revision = useSyncExternalStore(subscribeSessionChange, getSessionRevision, getSessionRevision);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const scopeRef = useRef<CategoryScope | null>(null);
  const latestRequest = useLatestRequest();
  const isCurrent = useCallback((scope: CategoryScope) => (
    scopeRef.current === scope && scope.revision === getSessionRevision()
  ), []);

  const load = useCallback(async (scope: CategoryScope) => {
    if (!scope.enabled || !isCurrent(scope)) return;
    setLoading(true);
    setError(false);
    const outcome = await latestRequest.run(
      async () => {
        const response = await categoryService.getCategories();
        if (!response.success) throw new Error('分类加载失败');
        return response.data || [];
      },
      (options) => { if (isCurrent(scope)) setCategories(options); },
      () => { if (isCurrent(scope)) { setError(true); message.error('获取分类失败，请稍后重试'); } },
    );
    if (outcome.isLatest && isCurrent(scope)) setLoading(false);
  }, [isCurrent, latestRequest]);

  useLayoutEffect(() => {
    const scope = { enabled, revision };
    scopeRef.current = scope;
    latestRequest.invalidate();
    setCategories([]);
    setLoading(false);
    setError(false);
    if (enabled) void load(scope);
    return () => {
      scopeRef.current = null;
      latestRequest.invalidate();
    };
  }, [enabled, revision, latestRequest, load]);

  const reload = useCallback(() => {
    const scope = scopeRef.current;
    // 保留的旧重试回调也不能借用新账号或新权限发请求。
    if (scope && scope.enabled === enabled && scope.revision === revision) void load(scope);
  }, [enabled, revision, load]);

  const mergeCreated = useCallback((category: Category) => {
    const scope = scopeRef.current;
    if (!scope || !isCurrent(scope)) return false;
    latestRequest.invalidate();
    setCategories(current => current.some(item => item.id === category.id) ? current : [...current, category]);
    setLoading(false); setError(false);
    return true;
  }, [isCurrent, latestRequest]);

  return { categories, loading, error, reload, mergeCreated };
};
