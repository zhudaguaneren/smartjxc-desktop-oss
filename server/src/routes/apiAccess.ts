import express, { type Request, type Response, type RequestHandler } from 'express';
import { body, param } from 'express-validator';
import { requireRole, standaloneUserAuthMiddleware } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import {
  API_ACCESS_SCOPES,
  ApiAccessError,
  createApiAccessKey,
  deleteApiAccessKey,
  listApiAccessKeys,
  revokeApiAccessKey,
} from '../services/apiAccessService';

const router = express.Router();
router.use(
  (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  },
  standaloneUserAuthMiddleware,
  requireRole('admin'),
);

const respondError = (res: Response, error: unknown): void => {
  res.status(error instanceof ApiAccessError ? error.statusCode : 503).json({
    success: false,
    message: error instanceof ApiAccessError ? error.message : 'API 接入服务暂不可用，请稍后重试',
  });
};

const validate: RequestHandler = (req, res, next) =>
  validateRequest(req, res, (error) => {
    if (error) {
      // 沿用统一校验中间件，并保持凭证接口不回显提交内容。
      res
        .status(400)
        .json({ success: false, message: '请求参数不合法，请检查名称、查询范围及有效期' });
      return;
    }
    next();
  });

router.get('/meta', (_req, res) => {
  res.json({
    success: true,
    data: {
      scopes: API_ACCESS_SCOPES,
      basePath: '/api/open/v1',
      openApiPath: '/api/open/v1/openapi.json',
    },
  });
});

router.get('/keys', async (req, res) => {
  try {
    res.json({ success: true, data: await listApiAccessKeys(req.user!.userId) });
  } catch (error) {
    respondError(res, error);
  }
});

router.post(
  '/keys',
  [
    body()
      .isObject({ strict: true })
      .bail()
      .custom((value) =>
        Object.keys(value).every((key) => ['name', 'scopes', 'expiresInDays'].includes(key)),
      ),
    body('name').isString().bail().trim().isLength({ min: 1, max: 80 }),
    body('scopes').isArray({ min: 1, max: 30 }),
    body('scopes.*')
      .isString()
      .bail()
      .isIn(API_ACCESS_SCOPES.map(({ key }) => key)),
    body('expiresInDays')
      .optional()
      .custom(
        (value) =>
          typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 365,
      ),
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      const data = await createApiAccessKey(req.user!, req.body, req.ip);
      res.setHeader('Location', `/api/api-access/keys/${data.key.id}`);
      res.status(201).json({ success: true, data });
    } catch (error) {
      respondError(res, error);
    }
  },
);

router.delete(
  '/keys/:id',
  [
    param('id')
      .matches(/^[1-9]\d*$/)
      .bail()
      .custom((value) => Number.isSafeInteger(Number(value))),
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      await revokeApiAccessKey(req.user!, Number(req.params.id), req.ip);
      res.json({ success: true });
    } catch (error) {
      respondError(res, error);
    }
  },
);

router.delete(
  '/keys/:id/record',
  [
    param('id')
      .matches(/^[1-9]\d*$/)
      .bail()
      .custom((value) => Number.isSafeInteger(Number(value))),
  ],
  validate,
  async (req: Request, res: Response) => {
    try {
      await deleteApiAccessKey(req.user!, Number(req.params.id), req.ip);
      res.json({ success: true, message: 'API 凭证记录已删除' });
    } catch (error) {
      respondError(res, error);
    }
  },
);

export default router;
