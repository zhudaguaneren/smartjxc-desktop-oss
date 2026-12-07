import type { RequestHandler } from 'express';
import { createStartupInstanceVerifier } from '../services/startupInstanceCredential';
import { localRequestBoundary } from './localRequestBoundary';

export const STARTUP_INSTANCE_HEADER = 'x-smartjxc-instance';

/** 尚未挂生产路由；传输边界与实例能力均不替代JWT、authEpoch或业务授权。 */
export function createStartupInstanceBoundary(credential: unknown): RequestHandler {
  const verify = createStartupInstanceVerifier(credential);
  return (req, res, next) =>
    localRequestBoundary(req, res, (error?: unknown) => {
      if (error !== undefined) {
        next(error);
        return;
      }
      let count = 0;
      for (let index = 0; index < req.rawHeaders.length; index += 2) {
        if (req.rawHeaders[index].toLowerCase() === STARTUP_INSTANCE_HEADER) count += 1;
      }
      if (count !== 1 || !verify(req.headers[STARTUP_INSTANCE_HEADER])) {
        res.setHeader('Cache-Control', 'no-store');
        res
          .status(403)
          .json({ success: false, code: 'STARTUP_INSTANCE_REJECTED', message: '启动实例凭据无效' });
        return;
      }
      next();
    });
}
