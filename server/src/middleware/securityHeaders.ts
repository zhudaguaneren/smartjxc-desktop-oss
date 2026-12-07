import type { Express } from 'express';
import helmet from 'helmet';

export const configureSecurityHeaders = (app: Express): void => {
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(
    helmet({
      // 回环服务使用本机HTTP，不能把未来随机端口升级为不存在的HTTPS。
      strictTransportSecurity: false,
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              defaultSrc: ["'self'"],
              baseUri: ["'self'"],
              objectSrc: ["'none'"],
              frameAncestors: ["'self'"],
              imgSrc: ["'self'", 'data:', 'blob:'],
              styleSrc: ["'self'", "'unsafe-inline'"],
              scriptSrc: ["'self'"],
              connectSrc: ["'self'", 'ws:', 'wss:'],
              upgradeInsecureRequests: null,
            },
          }
        : false,
    }),
  );
};
