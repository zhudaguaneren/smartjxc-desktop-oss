import SystemLog from '../models/SystemLog';
import type { Transaction } from 'sequelize';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';
type LogMeta = Record<string, unknown>;
type LogActionStatus = 'success' | 'failure';

const isDevelopment = process.env.NODE_ENV === 'development';
const sensitiveKeys = new Set([
  'authorization',
  'cookie',
  'password',
  'token',
  'jwt',
  'secret',
  'captcha',
  'captchacode',
  'captchaid',
]);

const normalizeError = (error: Error): LogMeta => ({
  name: error.name,
  message: error.message,
  stack: error.stack,
});

const redact = (value: unknown): unknown => {
  if (value instanceof Error) {
    return normalizeError(value);
  }

  if (Array.isArray(value)) {
    return value.map(redact);
  }

  if (!value || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value as LogMeta).map(([key, nestedValue]) => {
      const normalizedKey = key.toLowerCase();
      const shouldRedact = Array.from(sensitiveKeys).some((sensitiveKey) =>
        normalizedKey.includes(sensitiveKey),
      );

      return [key, shouldRedact ? '[REDACTED]' : redact(nestedValue)];
    }),
  );
};

const write = (level: LogLevel, message: string, meta?: LogMeta): void => {
  if (level === 'debug' && !isDevelopment) {
    return;
  }

  const payload = {
    time: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta: redact(meta) } : {}),
  };
  const line = JSON.stringify(payload);

  if (level === 'error') {
    console.error(line);
    return;
  }

  if (level === 'warn') {
    console.warn(line);
    return;
  }

  console.log(line);
};

export const logger = {
  debug: (message: string, meta?: LogMeta): void => write('debug', message, meta),
  info: (message: string, meta?: LogMeta): void => write('info', message, meta),
  warn: (message: string, meta?: LogMeta): void => write('warn', message, meta),
  error: (message: string, meta?: LogMeta): void => write('error', message, meta),
};

const createSystemLog = async (
  userId: number | null | undefined,
  username: string | null | undefined,
  module: string,
  action: string,
  details?: string,
  ip?: string,
  targetId?: string,
  status: LogActionStatus = 'success',
  transaction?: Transaction,
): Promise<void> => {
  await SystemLog.create(
    {
      userId,
      username: username || undefined,
      module,
      action,
      details,
      ip,
      targetId,
      status,
    },
    transaction ? { transaction } : undefined,
  );
};

export const logAction = async (
  userId: number | null | undefined,
  username: string | null | undefined,
  module: string,
  action: string,
  details?: string,
  ip?: string,
  targetId?: string,
  status: LogActionStatus = 'success',
  transaction?: Transaction,
): Promise<void> => {
  try {
    await createSystemLog(
      userId,
      username,
      module,
      action,
      details,
      ip,
      targetId,
      status,
      transaction,
    );
  } catch (error) {
    logger.error('system_log_create_failed', { error });
    // Don't throw error to prevent interrupting the main flow
  }
};

/**
 * 严格审计日志：必须加入调用方事务，写入失败原样抛出并由业务事务回滚。
 */
export const logActionStrict = async (
  transaction: Transaction,
  userId: number | null | undefined,
  username: string | null | undefined,
  module: string,
  action: string,
  details?: string,
  ip?: string,
  targetId?: string,
  status: LogActionStatus = 'success',
): Promise<void> => {
  await createSystemLog(
    userId,
    username,
    module,
    action,
    details,
    ip,
    targetId,
    status,
    transaction,
  );
};
