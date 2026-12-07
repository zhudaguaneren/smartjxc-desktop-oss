import { randomUUID } from 'node:crypto';
import express, { type Request, type Response, type RequestHandler } from 'express';
import { query, param } from 'express-validator';
import rateLimit from 'express-rate-limit';
import Decimal from 'decimal.js';
import { Op, type Model, type ModelStatic, type WhereOptions } from 'sequelize';
import {
  Product,
  Customer,
  Supplier,
  SalesOrder,
  PurchaseOrder,
  SalesItem,
  PurchaseItem,
} from '../models';
import { authenticateApiAccessToken, ApiAccessError } from '../services/apiAccessService';
import {
  buildOpenApiDocument,
  OPEN_API_RESOURCES,
  type OpenApiField,
} from '../services/openApiSchema';
import { logger } from '../utils/logger';
import { validateRequest } from '../middleware/validate';

const resourceModels: Record<string, ModelStatic<Model>> = {
  products: Product,
  stocks: Product,
  customers: Customer,
  suppliers: Supplier,
  sales: SalesOrder,
  purchases: PurchaseOrder,
};
const itemModels: Record<string, ModelStatic<Model>> = {
  sales: SalesItem,
  purchases: PurchaseItem,
};

export const projectOpenApiRecord = (
  record: Record<string, unknown>,
  fields: Record<string, OpenApiField>,
) =>
  Object.fromEntries(
    Object.entries(fields).map(([key, field]) => {
      const value = record[key];
      if (value === null || value === undefined) return [key, null];
      if (field.format === 'decimal') return [key, new Decimal(String(value)).toFixed(2)];
      if (field.format === 'date-time')
        return [key, (value instanceof Date ? value : new Date(String(value))).toISOString()];
      return [key, value];
    }),
  );

const fail = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ success: false, code, message, requestId: res.locals.requestId });

type ApiIdentity = Awaited<ReturnType<typeof authenticateApiAccessToken>>;
interface OpenApiOptions {
  authenticate?: (token: string) => Promise<ApiIdentity>;
  limit?: number;
}

export const createOpenApiRouter = (options: OpenApiOptions = {}) => {
  const router = express.Router();
  const authenticate = options.authenticate || authenticateApiAccessToken;
  router.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    res.setHeader('X-Request-Id', res.locals.requestId);
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // 仅公开接口定义，不含业务数据、部署地址或凭证。
  router.get('/openapi.json', (_req, res) => {
    res.json(buildOpenApiDocument());
  });
  router.use(async (req, res, next) => {
    const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
    if (!match || match[1].length > 8192) {
      fail(res, 401, 'UNAUTHORIZED', '请通过 Authorization: Bearer 提供专用 API 凭证');
      return;
    }
    try {
      res.locals.apiAccess = await authenticate(match[1]);
      next();
    } catch (error) {
      const status = error instanceof ApiAccessError ? error.statusCode : 500;
      const code =
        status === 401
          ? 'UNAUTHORIZED'
          : status === 503
            ? 'SERVICE_UNAVAILABLE'
            : 'INTERNAL_SERVER_ERROR';
      fail(
        res,
        status,
        code,
        status === 401 ? 'API 凭证无效、已过期或已撤销' : 'API 认证服务暂不可用',
      );
    }
  });
  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: options.limit === undefined ? 60 : options.limit,
      keyGenerator: (_req, res) => String((res.locals.apiAccess as ApiIdentity).keyId),
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => {
        fail(res, 429, 'RATE_LIMITED', '调用过于频繁，请按 Retry-After 等待后重试');
      },
    }),
  );
  router.use((req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD, OPTIONS');
      fail(res, 405, 'METHOD_NOT_ALLOWED', '智能体 API 仅支持只读查询');
      return;
    }
    next();
  });
  const validate: RequestHandler = (req, res, next) =>
    validateRequest(req, res, (error) => {
      if (error) {
        fail(res, 400, 'VALIDATION_ERROR', '查询参数无效，请核对接口定义中的类型和范围');
        return;
      }
      next();
    });

  for (const resource of OPEN_API_RESOURCES) {
    const model = resourceModels[resource.name];
    const authorize: RequestHandler = (_req, res, next) => {
      const identity = res.locals.apiAccess as ApiIdentity;
      const started = Date.now();
      res.once('finish', () =>
        logger.info('open_api_request', {
          requestId: res.locals.requestId,
          keyId: identity.keyId,
          userId: identity.user.userId,
          resource: resource.name,
          status: res.statusCode,
          durationMs: Date.now() - started,
        }),
      );
      if (!identity.scopes.includes(resource.scope)) {
        fail(res, 403, 'FORBIDDEN', `缺少 ${resource.scope} 授权范围或账号权限`);
        return;
      }
      next();
    };
    const allowedQueries = new Set(['page', 'pageSize', 'keyword', 'status', ...resource.filters]);
    const positiveInteger = (field: string, maximum: number) =>
      query(field)
        .optional()
        .custom((value: unknown) => typeof value === 'string' && /^[1-9]\d*$/.test(value))
        .bail()
        .isInt({ min: 1, max: maximum });
    const validators = [
      query().custom((value: Record<string, unknown>) =>
        Object.keys(value).every((key) => allowedQueries.has(key)),
      ),
      positiveInteger('page', 1_000_000),
      positiveInteger('pageSize', 100),
      query('keyword').optional().isString().bail().isLength({ max: 100 }),
      query('status').optional().isString().bail().isIn(resource.statuses),
      ...resource.filters.map((field) => positiveInteger(field, 2147483647)),
    ];
    router.get(
      `/${resource.name}`,
      authorize,
      validators,
      validate,
      async (req: Request, res: Response) => {
        try {
          const page = req.query.page === undefined ? 1 : Number(req.query.page);
          const pageSize = req.query.pageSize === undefined ? 20 : Number(req.query.pageSize);
          const where: Record<string | symbol, unknown> = {};
          if (req.query.status !== undefined) where.status = req.query.status;
          for (const field of resource.filters)
            if (req.query[field] !== undefined) where[field] = Number(req.query[field]);
          const keyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim() : '';
          if (keyword)
            where[Op.or] = resource.keywordFields.map((field) => ({
              [field]: { [Op.like]: `%${keyword}%` },
            }));
          const result = await model.findAndCountAll({
            attributes: Object.keys(resource.fields),
            where: where as WhereOptions,
            limit: pageSize,
            offset: (page - 1) * pageSize,
            order: [['id', 'DESC']],
            logging: false,
          });
          res.json({
            success: true,
            data: {
              list: result.rows.map((row) =>
                projectOpenApiRecord(row.get({ plain: true }), resource.fields),
              ),
              total: result.count,
              page,
              pageSize,
            },
          });
        } catch {
          fail(res, 500, 'INTERNAL_SERVER_ERROR', '查询失败，请稍后重试');
        }
      },
    );
    router.get(
      `/${resource.name}/:id`,
      authorize,
      param('id')
        .matches(/^[1-9]\d*$/)
        .bail()
        .isInt({ min: 1, max: 2147483647 }),
      query().custom((value: Record<string, unknown>) => Object.keys(value).length === 0),
      validate,
      async (req: Request, res: Response) => {
        try {
          const itemModel = itemModels[resource.name];
          const record = await model.findByPk(Number(req.params.id), {
            attributes: Object.keys(resource.fields),
            logging: false,
            ...(resource.itemFields
              ? {
                  include: [
                    { model: itemModel, as: 'items', attributes: Object.keys(resource.itemFields) },
                  ],
                  order: [[{ model: itemModel, as: 'items' }, 'id', 'ASC']],
                }
              : {}),
          });
          if (!record) {
            fail(res, 404, 'NOT_FOUND', '记录不存在');
            return;
          }
          const plain = record.get({ plain: true });
          const data = projectOpenApiRecord(plain, resource.fields);
          if (resource.itemFields)
            data.items = (plain.items as Record<string, unknown>[]).map((item) =>
              projectOpenApiRecord(item, resource.itemFields!),
            );
          res.json({ success: true, data });
        } catch {
          fail(res, 500, 'INTERNAL_SERVER_ERROR', '查询失败，请稍后重试');
        }
      },
    );
  }
  router.use((_req, res) => {
    fail(res, 404, 'NOT_FOUND', '接口不存在');
  });
  return router;
};

export default createOpenApiRouter();
