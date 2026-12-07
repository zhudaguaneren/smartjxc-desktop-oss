export type AutoBackupFrequency = 'daily' | 'weekly' | 'monthly';

export type ValidAutoBackupSettings = {
  enabled: boolean;
  frequency: AutoBackupFrequency;
  time: string;
  retention: number;
};

export type AutoBackupSettingsParseResult =
  | { ok: true; value: ValidAutoBackupSettings }
  | { ok: false; reason: string };

export const DEFAULT_AUTO_BACKUP_SETTINGS: ValidAutoBackupSettings = {
  enabled: false,
  frequency: 'daily',
  time: '02:00',
  retention: 30,
};

export const parseAutoBackupSettingsInput = (
  input: Record<string, unknown>,
): AutoBackupSettingsParseResult => {
  if (typeof input.enabled !== 'boolean') {
    return { ok: false, reason: 'enabled 必须为布尔值' };
  }
  if (!['daily', 'weekly', 'monthly'].includes(String(input.frequency))) {
    return { ok: false, reason: 'frequency 必须为 daily、weekly 或 monthly' };
  }
  if (typeof input.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time)) {
    return { ok: false, reason: 'time 必须为 HH:mm 格式的有效时间' };
  }
  if (
    !Number.isInteger(input.retention) ||
    Number(input.retention) < 1 ||
    Number(input.retention) > 3650
  ) {
    return { ok: false, reason: 'retention 必须为 1-3650 的整数' };
  }

  return {
    ok: true,
    value: {
      enabled: input.enabled,
      frequency: input.frequency as AutoBackupFrequency,
      time: input.time,
      retention: Number(input.retention),
    },
  };
};

export const parseStoredAutoBackupSettings = (
  configs: Array<{ configKey: string; configValue: string }>,
): AutoBackupSettingsParseResult => {
  const values = new Map(configs.map((config) => [config.configKey, config.configValue]));
  const enabledRaw = values.get('auto_backup_enabled');
  const retentionRaw = values.get('auto_backup_retention');
  const enabled =
    enabledRaw === undefined
      ? DEFAULT_AUTO_BACKUP_SETTINGS.enabled
      : enabledRaw === 'true'
        ? true
        : enabledRaw === 'false'
          ? false
          : enabledRaw;
  const retention =
    retentionRaw === undefined
      ? DEFAULT_AUTO_BACKUP_SETTINGS.retention
      : /^\d+$/.test(retentionRaw)
        ? Number(retentionRaw)
        : retentionRaw;
  return parseAutoBackupSettingsInput({
    enabled,
    frequency: values.get('auto_backup_frequency') ?? DEFAULT_AUTO_BACKUP_SETTINGS.frequency,
    time: values.get('auto_backup_time') ?? DEFAULT_AUTO_BACKUP_SETTINGS.time,
    retention,
  });
};

export const toAutoBackupCron = (settings: ValidAutoBackupSettings): string => {
  const [hour, minute] = settings.time.split(':');
  const normalizedHour = String(Number(hour));
  const normalizedMinute = String(Number(minute));
  if (settings.frequency === 'weekly') return `${normalizedMinute} ${normalizedHour} * * 1`;
  if (settings.frequency === 'monthly') return `${normalizedMinute} ${normalizedHour} 1 * *`;
  return `${normalizedMinute} ${normalizedHour} * * *`;
};
