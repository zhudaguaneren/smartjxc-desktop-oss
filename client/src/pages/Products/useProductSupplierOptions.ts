import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { getSessionRevision, subscribeSessionChange } from '../../lib/sessionBoundary';
import { supplierService, type Supplier } from '../../services/suppliers';

type SupplierScope = { enabled: boolean; revision: number };

/** 供应商选项独立恢复，重试只更新选项，不回填或重置商品表单。 */
export const useProductSupplierOptions = (enabled: boolean) => {
  const revision = useSyncExternalStore(subscribeSessionChange, getSessionRevision, getSessionRevision);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const scopeRef = useRef<SupplierScope | null>(null);
  const latestRequest = useLatestRequest();
  const isCurrent = useCallback((scope: SupplierScope) => (
    scopeRef.current === scope && scope.revision === getSessionRevision()
  ), []);

  const load = useCallback(async (scope: SupplierScope) => {
    if (!scope.enabled || !isCurrent(scope)) return;
    setLoading(true);
    setError(false);
    const outcome = await latestRequest.run(
      async () => {
        const response = await supplierService.getAllSuppliers({ silentError: true });
        if (!response.success) throw new Error('供应商选项加载失败');
        return response.data || [];
      },
      (options) => { if (isCurrent(scope)) setSuppliers(options); },
      () => { if (isCurrent(scope)) setError(true); },
    );
    if (outcome.isLatest && isCurrent(scope)) setLoading(false);
  }, [isCurrent, latestRequest]);

  useLayoutEffect(() => {
    const scope = { enabled, revision };
    scopeRef.current = scope;
    latestRequest.invalidate();
    setSuppliers([]);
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

  return { suppliers, loading, error, reload };
};
