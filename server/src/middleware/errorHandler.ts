import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/errors';
import { ValidationError, UniqueConstraintError, ForeignKeyConstraintError } from 'sequelize';
import { logger } from '../utils/logger';

type MessageCarrier = {
  message?: unknown;
};

type ValidationDetailsCarrier = MessageCarrier & {
  name?: unknown;
  details?: unknown;
  status?: unknown;
};

type ErrorResponsePayload = {
  success: false;
  message: string;
  code: string;
  requestId: string;
  debug?: {
    name: string;
    message: string;
    stack?: string;
  };
};

const isProduction = process.env.NODE_ENV === 'production';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const readMessage = (value: unknown): string | undefined => {
  if (typeof value === 'string' && value.trim()) {
    return value;
  }

  if (isObject(value) && typeof value.message === 'string' && value.message.trim()) {
    return value.message;
  }

  return undefined;
};

const readDetailMessages = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => readMessage(item))
    .filter((message): message is string => Boolean(message));
};

const createRequestId = (): string =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const readRequestId = (req: Request): string => {
  const headerValue = req.headers['x-request-id'];
  if (Array.isArray(headerValue)) {
    return headerValue[0] || createRequestId();
  }
  return headerValue || createRequestId();
};

// Custom error handling middleware
const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const requestId = readRequestId(req);

  let statusCode = 500;
  let message = '服务器错误';
  let code = 'INTERNAL_SERVER_ERROR';

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    message = err.expose ? err.message : message;
    code = err.code || code;
  } else if (err instanceof UniqueConstraintError) {
    // 唯一约束错误继承 ValidationError，必须先匹配子类。
    statusCode = 409;
    message = '数据重复，请检查唯一性字段';
    code = 'UNIQUE_CONSTRAINT_ERROR';
  } else if (err instanceof ValidationError) {
    statusCode = 400;
    message = err.errors.map((errorItem) => errorItem.message).join(', ');
    code = 'VALIDATION_ERROR';
  } else if (err instanceof ForeignKeyConstraintError) {
    statusCode = 400;
    message = '关联数据不存在或无法删除';
    code = 'FOREIGN_KEY_CONSTRAINT_ERROR';
  } else if ((err as ValidationDetailsCarrier | undefined)?.name === 'ValidationError') {
    statusCode = 400;
    const detailMessages = readDetailMessages((err as ValidationDetailsCarrier).details);
    message = detailMessages.length > 0 ? detailMessages.join(', ') : readMessage(err) || message;
    code = 'VALIDATION_ERROR';
  } else if (isObject(err) && typeof (err as ValidationDetailsCarrier).status === 'number') {
    statusCode = (err as ValidationDetailsCarrier).status as number;
    message = readMessage(err) || message;
    code = `HTTP_${statusCode}`;
  }

  const logMeta = {
    requestId,
    method: req.method,
    path: req.originalUrl || req.path,
    statusCode,
    code,
    message,
    userId: req.user?.userId,
    role: req.user?.role,
    ip: req.ip,
  };

  if (statusCode >= 500) {
    logger.error('request_error', { ...logMeta, error: err });
  } else {
    logger.warn('request_error', logMeta);
  }

  const response: ErrorResponsePayload = {
    success: false,
    message,
    code,
    requestId,
  };

  if (!isProduction && err instanceof Error) {
    response.debug = {
      name: err.name,
      message: err.message,
      stack: err.stack,
    };
  }

  res.status(statusCode).json(response);
};

export default errorHandler;
