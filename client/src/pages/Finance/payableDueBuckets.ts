import dayjs, { type Dayjs } from 'dayjs';

export const PAYABLE_DUE_BUCKETS = [
  { key: 'overdue', label: '已逾期', color: 'red' },
  { key: 'due-in-3-days', label: '3天内到期', color: 'volcano' },
  { key: 'due-in-4-7-days', label: '4-7天到期', color: 'orange' },
  { key: 'due-in-8-14-days', label: '8-14天到期', color: 'gold' },
  { key: 'due-after-14-days', label: '14天后', color: 'blue' },
  { key: 'no-due-date', label: '未设置账期', color: 'default' },
] as const;

export type PayableBucketFilterKey = typeof PAYABLE_DUE_BUCKETS[number]['key'];

export interface PayableBucketCandidate {
  balance: number;
  earliestDueDate?: string;
  upcomingDueDates?: Array<{
    date: string;
  }>;
}

const payableBucketMap = new Map<PayableBucketFilterKey, (typeof PAYABLE_DUE_BUCKETS)[number]>(
  PAYABLE_DUE_BUCKETS.map((item) => [item.key, item]),
);

export function parsePayableBucketFilter(value?: string | null): PayableBucketFilterKey | null {
  if (!value) {
    return null;
  }

  return payableBucketMap.has(value as PayableBucketFilterKey) ? (value as PayableBucketFilterKey) : null;
}

export function getPayableBucketFilterKeyFromLabel(label: string): PayableBucketFilterKey | null {
  return PAYABLE_DUE_BUCKETS.find((item) => item.label === label)?.key ?? null;
}

export function getPayableBucketFilterLabel(key: PayableBucketFilterKey): string {
  return payableBucketMap.get(key)?.label ?? key;
}

export function getPayableBucketFilterColor(key: PayableBucketFilterKey): string {
  return payableBucketMap.get(key)?.color ?? 'default';
}

function getDaysUntilDue(dueDate: string, today: Dayjs): number | null {
  const parsedDate = dayjs(dueDate);
  if (!parsedDate.isValid()) {
    return null;
  }

  return parsedDate.startOf('day').diff(today.startOf('day'), 'day');
}

function resolvePayableBucket(daysUntilDue: number | null): PayableBucketFilterKey {
  if (daysUntilDue === null) {
    return 'no-due-date';
  }
  if (daysUntilDue < 0) {
    return 'overdue';
  }
  if (daysUntilDue <= 3) {
    return 'due-in-3-days';
  }
  if (daysUntilDue <= 7) {
    return 'due-in-4-7-days';
  }
  if (daysUntilDue <= 14) {
    return 'due-in-8-14-days';
  }
  return 'due-after-14-days';
}

export function getSupplierPayableBucketKeys(
  supplier: PayableBucketCandidate,
  today: Dayjs = dayjs(),
): PayableBucketFilterKey[] {
  if (supplier.balance <= 0) {
    return [];
  }

  const dueDates = (supplier.upcomingDueDates ?? []).map((item) => item.date).filter(Boolean);
  if (dueDates.length === 0 && supplier.earliestDueDate) {
    dueDates.push(supplier.earliestDueDate);
  }
  if (dueDates.length === 0) {
    return ['no-due-date'];
  }

  const bucketKeys = new Set<PayableBucketFilterKey>();
  dueDates.forEach((dueDate) => {
    bucketKeys.add(resolvePayableBucket(getDaysUntilDue(dueDate, today)));
  });
  return Array.from(bucketKeys);
}

export function matchesPayableBucket(
  supplier: PayableBucketCandidate,
  bucketKey: PayableBucketFilterKey,
  today: Dayjs = dayjs(),
): boolean {
  return getSupplierPayableBucketKeys(supplier, today).includes(bucketKey);
}
