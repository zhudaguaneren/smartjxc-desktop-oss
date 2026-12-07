type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const isDevelopment = import.meta.env?.DEV === true;

type LogDetail = unknown;

const write = (level: LogLevel, message: string, ...details: LogDetail[]): void => {
  if (!isDevelopment) {
    return;
  }

  const logger = console[level];
  if (details.length > 0) {
    logger(message, ...details);
    return;
  }

  logger(message);
};

export const clientLogger = {
  debug: (message: string, ...details: LogDetail[]): void => write('debug', message, ...details),
  info: (message: string, ...details: LogDetail[]): void => write('info', message, ...details),
  warn: (message: string, ...details: LogDetail[]): void => write('warn', message, ...details),
  error: (message: string, ...details: LogDetail[]): void => write('error', message, ...details),
};

export default clientLogger;
