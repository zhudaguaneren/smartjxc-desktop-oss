import { useEffect, useRef, useState } from "react";
import { useLatestRequest } from "../../hooks/useLatestRequest";

export function usePaymentOrders<T>(scope?: unknown) {
  const guard = useLatestRequest(scope);
  const [orders, setOrders] = useState<T[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const ready = useRef(false);
  const currentScope = useRef(scope);
  useEffect(
    () => {
      currentScope.current = scope;
      ready.current = false;
      setOrders([]);
      setStatus("idle");
      return () => { ready.current = false; };
    },
    [scope],
  );
  const reset = () => {
    guard.invalidate();
    ready.current = false;
    setOrders([]);
    setStatus("idle");
  };
  const load = async (
    fetcher: () => Promise<{ success: boolean; data?: T[] }>,
  ) => {
    ready.current = false;
    setOrders([]);
    setStatus("loading");
    return guard.run(
      fetcher,
      (response) => {
        if (!response.success || !response.data)
          throw new Error("获取订单失败");
        setOrders(response.data);
        ready.current = true;
        setStatus("ready");
      },
      () => {
        ready.current = false;
        setOrders([]);
        setStatus("error");
      },
    );
  };
  return {
    orders,
    status,
    ready: status === "ready" && currentScope.current === scope,
    canSubmit: () => ready.current && currentScope.current === scope,
    load,
    reset,
  };
}
