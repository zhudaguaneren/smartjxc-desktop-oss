export class ApiError extends Error {
  public statusCode: number;
  public isOperational: boolean;
  public code: string;
  public expose: boolean;

  constructor(
    statusCode: number,
    message: string,
    code = 'API_ERROR',
    isOperational = true,
    expose = true,
    stack = '',
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.code = code;
    this.expose = expose;
    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

export const badRequest = (message = '请求参数错误', code = 'BAD_REQUEST'): ApiError =>
  new ApiError(400, message, code);

export const unauthorized = (message = '未授权访问，请先登录', code = 'UNAUTHORIZED'): ApiError =>
  new ApiError(401, message, code);

export const forbidden = (message = '权限不足', code = 'FORBIDDEN'): ApiError =>
  new ApiError(403, message, code);

export const notFound = (message = '资源不存在', code = 'NOT_FOUND'): ApiError =>
  new ApiError(404, message, code);

export const conflict = (message = '数据冲突', code = 'CONFLICT'): ApiError =>
  new ApiError(409, message, code);
