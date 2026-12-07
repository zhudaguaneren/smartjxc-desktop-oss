import { useUserStore } from '../stores/userStore';
import { postJson, type ApiResponse } from './api';
import { createFinancePaymentSender } from './financePaymentIdempotency';

// 未决意图按账号隔离；刷新和重新认证不改变原键，明确成功后下一笔使用新键。
export const sendIdempotentMutation = createFinancePaymentSender<object, unknown>(
  (path, payload, config) => postJson<ApiResponse>(path, payload, config),
  () => useUserStore.getState().user?.id,
);
