import { useEffect, useRef } from 'react';

type RequestResult<T> = {
  isLatest: boolean;
  result?: T;
  error?: unknown;
};

export function createLatestRequestGuard() {
  let latestRequestId = 0;

  return {
    invalidate() { latestRequestId += 1; },
    async run<T>(
      request: () => Promise<T>,
      onSuccess: (result: T) => void,
      onError?: (error: unknown) => void,
    ): Promise<RequestResult<T>> {
      const requestId = ++latestRequestId;

      try {
        const result = await request();
        const isLatest = requestId === latestRequestId;
        if (isLatest) {
          onSuccess(result);
        }
        return { isLatest, result };
      } catch (error) {
        const isLatest = requestId === latestRequestId;
        if (isLatest) {
          onError?.(error);
        }
        return { isLatest, error };
      }
    },
  };
}

/** 作用域变化和卸载均使在途结果失效；参数应使用稳定的单据 ID 等值。 */
export function useLatestRequest(scope?: unknown) {
  const guardRef = useRef<ReturnType<typeof createLatestRequestGuard>>();

  if (!guardRef.current) {
    guardRef.current = createLatestRequestGuard();
  }

  const guard = guardRef.current;
  useEffect(() => () => { guard.invalidate(); }, [guard, scope]);
  return guard;
}
