/*
 * 仅复用 serve-static 1.16.3 的默认行为，完整原 MIT 许可保留在本文件末尾。
 * Copyright (c) 2010 Sencha Inc.
 * Copyright (c) 2011 LearnBoost
 * Copyright (c) 2011 TJ Holowaychuk
 * Copyright (c) 2014-2016 Douglas Christopher Wilson
 */
import { resolve } from 'node:path';
import { format, type UrlWithStringQuery } from 'node:url';
import encodeUrl from 'encodeurl';
import escapeHtml from 'escape-html';
import express, { type Request, type RequestHandler, type Response } from 'express';
import parseUrl from 'parseurl';
import type send from 'send';
import { createOwnedSendStream } from './ownedFileSender';
import type { SendStreamWorkOwner } from './sendStreamWorkOwner';

type DirectorySender = send.SendStream & { req: Request };

function redirectDirectory(this: DirectorySender, res: Response): void {
  if (this.hasTrailingSlash()) {
    this.error(404);
    return;
  }

  const originalUrl = parseUrl.original(this.req) as UrlWithStringQuery;
  originalUrl.path = null;
  const pathname = originalUrl.pathname + '/';
  let leading = 0;
  while (pathname.charCodeAt(leading) === 0x2f) leading++;
  originalUrl.pathname = leading > 1 ? '/' + pathname.substr(leading) : pathname;

  const location = encodeUrl(format(originalUrl));
  const document =
    '<!DOCTYPE html>\n' +
    '<html lang="en">\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<title>Redirecting</title>\n' +
    '</head>\n' +
    '<body>\n' +
    '<pre>Redirecting to ' +
    escapeHtml(location) +
    '</pre>\n' +
    '</body>\n' +
    '</html>\n';

  res.statusCode = 301;
  res.setHeader('Content-Type', 'text/html; charset=UTF-8');
  res.setHeader('Content-Length', Buffer.byteLength(document));
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Location', location);
  res.end(document);
}

/** 只用于当前默认静态挂载。无owner直接返回原工厂；原send继续负责缓存/范围/文件。 */
export function createOwnedStaticFiles(
  root: string,
  selectWorkOwner?: (req: Request) => SendStreamWorkOwner,
): RequestHandler {
  if (selectWorkOwner === undefined) return express.static(root);
  if (!root) throw new TypeError('root path required');
  if (typeof root !== 'string') throw new TypeError('root path must be a string');

  const options = Object.create(null) as send.SendOptions & { maxage: number };
  options.maxage = 0;
  options.root = resolve(root);

  return function serveStatic(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let forwardError = false;
    const originalUrl = parseUrl.original(req) as UrlWithStringQuery;
    let pathname = (parseUrl(req) as UrlWithStringQuery).pathname as string;
    // 保留挂载点缺尾斜线时的原重定向判断。
    if (pathname === '/' && (originalUrl.pathname as string).substr(-1) !== '/') pathname = '';

    // 只在原GET/HEAD发送路径取本请求归属。缺少归属不能悄悄回到无归属发送。
    const owner = selectWorkOwner(req);
    if (typeof owner !== 'function') throw new TypeError('未确认静态文件工作归属');
    const stream = createOwnedSendStream(req, pathname, options, owner);
    stream.on('directory', redirectDirectory);
    stream.on('file', () => {
      forwardError = true;
    });
    stream.on('error', (error: Error & { statusCode: number }) => {
      if (forwardError || !(error.statusCode < 500)) {
        next(error);
        return;
      }
      next();
    });
    stream.pipe(res);
  };
}

/*
(The MIT License)

Copyright (c) 2010 Sencha Inc.
Copyright (c) 2011 LearnBoost
Copyright (c) 2011 TJ Holowaychuk
Copyright (c) 2014-2016 Douglas Christopher Wilson

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/
