import bodyParser from 'body-parser';
import type { RequestHandler } from 'express';
import { ApiError } from '../utils/errors';
import { withBodyParserWorkOwner, type BodyParserWorkOwner } from './bodyParserWorkOwner';

const defaultParser = bodyParser.json({ limit: '2mb' });
const stocktakeParser = bodyParser.json({ limit: '4mb' });

// 批量盘点需完整提交实盘明细，2000 项中文差异原因可能超过通用请求上限。
export const apiJsonParser: RequestHandler = (req, res, next) => {
  const isStocktake = req.path === '/api/stocktakes' || req.path.startsWith('/api/stocktakes/');
  return (isStocktake ? stocktakeParser : defaultParser)(req, res, (error: unknown) => {
    if (
      error !== null &&
      typeof error === 'object' &&
      'type' in error &&
      error.type === 'entity.parse.failed' &&
      'status' in error &&
      error.status === 400
    ) {
      // JSON 语法错误可能包含正文片段；新建安全错误，连开发模式也不复用原始堆栈或 body。
      next(new ApiError(400, '请求 JSON 格式无效', 'HTTP_400'));
      return;
    }
    next(error);
  });
};

/** 显式选择自有请求能力后才注入owner；原正式导出及无owner调用保持原parser引用。 */
export const createApiJsonParser = (owner?: BodyParserWorkOwner): RequestHandler =>
  withBodyParserWorkOwner(apiJsonParser, owner);
