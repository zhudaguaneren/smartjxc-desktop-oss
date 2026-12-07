import { parseAutoBackupSettingsInput, type ValidAutoBackupSettings } from './autoBackupSettings';

export const AUTO_BACKUP_TIMEZONE = 'Asia/Shanghai';
const calendarFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: AUTO_BACKUP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

// 以 UTC 容器保存上海日历字段，日/月运算不依赖进程的本地时区。
const shanghaiCalendar = (instant: Date): Date => {
  const parts = new Map(
    calendarFormatter.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  return new Date(
    Date.UTC(
      Number(parts.get('year')),
      Number(parts.get('month')) - 1,
      Number(parts.get('day')),
      Number(parts.get('hour')),
      Number(parts.get('minute')),
      Number(parts.get('second')),
    ),
  );
};

const calendarInstant = (calendar: Date): number => {
  const expected = calendar.getTime();
  let instant = expected;
  for (let attempt = 0; attempt < 3; attempt++) {
    const difference = expected - shanghaiCalendar(new Date(instant)).getTime();
    if (difference === 0) return instant;
    instant += difference;
  }
  return NaN;
};

/** 只认可 ORM 返回的时间点，不解析可能缺少时区的字符串或猜测坏记录。 */
export const isStartupBackupDue = (
  settings: ValidAutoBackupSettings,
  lastSuccessAt: unknown,
  now: Date,
): boolean => {
  const parsed = parseAutoBackupSettingsInput(settings);
  if (!parsed.ok || !parsed.value.enabled || !Number.isFinite(now.getTime())) return false;
  if (
    !(lastSuccessAt instanceof Date) ||
    !Number.isFinite(lastSuccessAt.getTime()) ||
    lastSuccessAt.getTime() > now.getTime()
  )
    return true;

  const calendar = shanghaiCalendar(now);
  const [hour, minute] = parsed.value.time.split(':').map(Number);
  calendar.setUTCHours(hour, minute, 0, 0);
  if (settings.frequency === 'weekly') {
    calendar.setUTCDate(calendar.getUTCDate() - ((calendar.getUTCDay() + 6) % 7));
  } else if (settings.frequency === 'monthly') calendar.setUTCDate(1);

  if (calendarInstant(calendar) > now.getTime()) {
    if (settings.frequency === 'monthly') calendar.setUTCMonth(calendar.getUTCMonth() - 1);
    else calendar.setUTCDate(calendar.getUTCDate() - (settings.frequency === 'weekly' ? 7 : 1));
  }
  const dueAt = calendarInstant(calendar);
  return Number.isFinite(dueAt) && lastSuccessAt.getTime() < dueAt;
};
