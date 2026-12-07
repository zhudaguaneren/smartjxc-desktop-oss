import dayjs, { type Dayjs } from 'dayjs';

export const RECEIVABLE_AGING_BUCKETS = [
  { key: 'current', label: '未到期', color: 'blue' },
  { key: 'overdue-1-30', label: '逾期1-30天', color: 'orange' },
  { key: 'overdue-31-60', label: '逾期31-60天', color: 'volcano' },
  { key: 'overdue-61-90', label: '逾期61-90天', color: 'red' },
  { key: 'overdue-90-plus', label: '逾期90天以上', color: 'magenta' },
] as const;

export type AgingBucketFilterKey = typeof RECEIVABLE_AGING_BUCKETS[number]['key'];

export interface ReceivableAgingCandidate {
  balance: number;
  earliestDueDate?: string;
  upcomingDueDates?: Array<{
    date: string;
  }>;
}

const agingBucketMap = new Map<AgingBucketFilterKey, (typeof RECEIVABLE_AGING_BUCKETS)[number]>(
  RECEIVABLE_AGING_BUCKETS.map((item) => [item.key, item]),
);

export function parseAgingBucketFilter(value?: string | null): AgingBucketFilterKey | null {
  if (!value) {
    return null;
  }

  return agingBucketMap.has(value as AgingBucketFilterKey) ? (value as AgingBucketFilterKey) : null;
}

export function getAgingBucketFilterKeyFromLabel(label: string): AgingBucketFilterKey | null {
  return RECEIVABLE_AGING_BUCKETS.find((item) => item.label === label)?.key ?? null;
}

export function getAgingBucketFilterLabel(key: AgingBucketFilterKey): string {
  return agingBucketMap.get(key)?.label ?? key;
}

export function getAgingBucketFilterColor(key: AgingBucketFilterKey): string {
  return agingBucketMap.get(key)?.color ?? 'default';
}

function getOverdueDays(dueDate: string, today: Dayjs): number {
  const parsedDate = dayjs(dueDate);
  if (!parsedDate.isValid()) {
    return 0;
  }

  const diff = today.startOf('day').diff(parsedDate.startOf('day'), 'day');
  return diff > 0 ? diff : 0;
}

function resolveBucketByOverdueDays(overdueDays: number): AgingBucketFilterKey {
  if (overdueDays <= 0) {
    return 'current';
  }
  if (overdueDays <= 30) {
    return 'overdue-1-30';
  }
  if (overdueDays <= 60) {
    return 'overdue-31-60';
  }
  if (overdueDays <= 90) {
    return 'overdue-61-90';
  }
  return 'overdue-90-plus';
}

export function getCustomerAgingBucketKeys(
  customer: ReceivableAgingCandidate,
  today: Dayjs = dayjs(),
): AgingBucketFilterKey[] {
  if (customer.balance <= 0) {
    return [];
  }

  const dueDates = (customer.upcomingDueDates ?? [])
    .map((item) => item.date)
    .filter(Boolean);

  if (dueDates.length === 0 && customer.earliestDueDate) {
    dueDates.push(customer.earliestDueDate);
  }

  if (dueDates.length === 0) {
    return ['current'];
  }

  const bucketKeys = new Set<AgingBucketFilterKey>();
  dueDates.forEach((dueDate) => {
    bucketKeys.add(resolveBucketByOverdueDays(getOverdueDays(dueDate, today)));
  });

  return Array.from(bucketKeys);
}

export function matchesReceivableAgingBucket(
  customer: ReceivableAgingCandidate,
  bucketKey: AgingBucketFilterKey,
  today: Dayjs = dayjs(),
): boolean {
  return getCustomerAgingBucketKeys(customer, today).includes(bucketKey);
}
