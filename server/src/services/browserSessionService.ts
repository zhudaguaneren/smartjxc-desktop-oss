import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getLocalRequestOrigin } from '../middleware/localRequestBoundary';

type SessionKind = 'user';
const REFRESH_SECONDS = 7 * 24 * 60 * 60;
const sessionCookie = (kind: SessionKind) => {
  if (kind !== 'user') throw new jwt.JsonWebTokenError('无效的刷新会话用途');
  return { name: 'smartjxc_refresh', path: '/api/auth' };
};
const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET environment variable is required');
  return process.env.JWT_SECRET;
};

// Cookie 只在登录时签发，刷新不延长其绝对有效期，也不会覆盖另一登录刚写入的 Cookie。
export function setBrowserRefreshCookie(
  req: Request,
  res: Response,
  kind: SessionKind,
  subjectId: number,
  authEpoch: string,
): void {
  const cookie = sessionCookie(kind);
  const token = jwt.sign(
    { actorType: 'browser_refresh', sessionKind: kind, subjectId, authEpoch },
    secret(),
    {
      expiresIn: REFRESH_SECONDS,
      issuer: 'smartjxc',
      audience: 'smartjxc-browser-refresh',
    },
  );
  res.setHeader(
    'Set-Cookie',
    `${cookie.name}=${token}; Path=${cookie.path}; Max-Age=${REFRESH_SECONDS}; HttpOnly; SameSite=Strict${req.secure ? '; Secure' : ''}`,
  );
}

export function clearBrowserRefreshCookie(req: Request, res: Response, kind: SessionKind): void {
  const cookie = sessionCookie(kind);
  res.setHeader(
    'Set-Cookie',
    `${cookie.name}=; Path=${cookie.path}; Max-Age=0; HttpOnly; SameSite=Strict${req.secure ? '; Secure' : ''}`,
  );
}

export function readBrowserRefresh(
  req: Request,
  kind: SessionKind,
): { subjectId: number; authEpoch: string } {
  const name = sessionCookie(kind).name;
  const values = (req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`));
  if (values.length !== 1) throw new jwt.JsonWebTokenError('缺少刷新会话');
  const decoded = jwt.verify(values[0].slice(name.length + 1), secret(), {
    algorithms: ['HS256'],
    issuer: 'smartjxc',
    audience: 'smartjxc-browser-refresh',
  });
  if (
    typeof decoded === 'string' ||
    decoded.actorType !== 'browser_refresh' ||
    decoded.sessionKind !== kind ||
    !Number.isSafeInteger(decoded.subjectId) ||
    decoded.subjectId <= 0 ||
    typeof decoded.authEpoch !== 'string'
  )
    throw new jwt.JsonWebTokenError('无效的刷新会话');
  return { subjectId: decoded.subjectId as number, authEpoch: decoded.authEpoch };
}

// 不接受表单或第三方站点触发的 Cookie 认证请求；非浏览器调用也需显式声明请求头。
export function requireBrowserSessionRequest(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.headers['x-smartjxc-session'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site') {
    res.status(403).json({ success: false, message: '会话请求来源无效' });
    return;
  }
  const origin = req.headers.origin;
  if (
    origin !== undefined &&
    (!req.socket ||
      getLocalRequestOrigin(req) !== origin ||
      req.headers.host !== origin.slice('http://'.length))
  ) {
    res.status(403).json({ success: false, message: '会话请求来源无效' });
    return;
  }
  next();
}
