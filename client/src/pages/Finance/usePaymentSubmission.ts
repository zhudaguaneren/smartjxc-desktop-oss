import { useCallback, useRef, useState } from 'react';

/** 从表单校验开始同步加锁，避免同一轮渲染中的重复点击发起两笔现金流水。 */
export const usePaymentSubmission = () => {
  const inFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const submitOnce = useCallback(async (submit: () => Promise<void>): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      await submit();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }, []);
  return { submitting, submitOnce };
};
