export interface PayableOrderDueDateCandidate {
  createdAt?: string | Date | null;
  dueDate?: string | null;
}

export function resolvePayableOrderDueDate(
  order: PayableOrderDueDateCandidate,
  paymentTerms?: number | null,
): string | null {
  const hasValidPaymentTerms =
    paymentTerms !== null
    && paymentTerms !== undefined
    && Number.isFinite(Number(paymentTerms))
    && Number(paymentTerms) >= 0;
  const fallbackDueDate =
    typeof order.dueDate === 'string' && order.dueDate.trim() ? order.dueDate : null;

  if (!hasValidPaymentTerms) {
    return fallbackDueDate;
  }

  const createdAtDate = order.createdAt ? new Date(order.createdAt) : null;
  if (!createdAtDate || Number.isNaN(createdAtDate.getTime())) {
    return fallbackDueDate;
  }

  createdAtDate.setDate(createdAtDate.getDate() + Number(paymentTerms));
  return createdAtDate.toISOString().split('T')[0];
}
