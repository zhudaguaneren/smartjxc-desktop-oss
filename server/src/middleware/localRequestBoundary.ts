import type { Request, RequestHandler, Response } from 'express';

/** 来源绑定当前连接的实际回环端口，不使用可伪造的转发头或环境白名单。 */
export function getLocalRequestOrigin(req: Request): string | undefined {
  const { localAddress, localPort } = req.socket;
  if (
    localAddress !== '127.0.0.1' ||
    !Number.isInteger(localPort) ||
    localPort === undefined ||
    localPort <= 0 ||
    localPort > 65535
  ) {
    return undefined;
  }
  return `http://127.0.0.1:${localPort}`;
}

function rejectLocalRequest(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.status(403).json({
    success: false,
    code: 'LOCAL_REQUEST_REJECTED',
    message: '本机请求来源无效',
  });
}

/** 仅是本机传输边界；业务认证和未来的重置实例凭证仍须各自校验。 */
export const localRequestBoundary: RequestHandler = (req, res, next) => {
  const origin = getLocalRequestOrigin(req);
  const hostHeaders = req.rawHeaders.filter((_, index) =>
    index % 2 === 0 ? req.rawHeaders[index].toLowerCase() === 'host' : false,
  );
  if (
    !origin ||
    hostHeaders.length !== 1 ||
    req.headers.host !== origin.slice('http://'.length) ||
    (req.headers.origin !== undefined && req.headers.origin !== origin) ||
    req.headers['sec-fetch-site'] === 'cross-site' ||
    !req.url.startsWith('/')
  ) {
    rejectLocalRequest(res);
    return;
  }
  next();
};

/** 仅供已通过本机与实例边界的可信写入口，必须显式提供唯一匹配的来源。 */
export const requireExactLocalRequestOrigin: RequestHandler = (req, res, next) => {
  const origin = getLocalRequestOrigin(req);
  const originHeaders = req.rawHeaders.filter((_, index) =>
    index % 2 === 0 ? req.rawHeaders[index].toLowerCase() === 'origin' : false,
  );
  if (!origin || req.headers.origin !== origin || originHeaders.length !== 1) {
    rejectLocalRequest(res);
    return;
  }
  next();
};
