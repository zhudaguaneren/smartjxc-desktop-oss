import type { RequestHandler } from 'express';
import { notFound } from '../utils/errors';

const apiNotFound: RequestHandler = (_req, _res, next) => {
  next(notFound('接口不存在'));
};

export default apiNotFound;
