'use strict';

/*
 * 参数处理、绝对路径判断及完成桥改写自Express 4.22.2（MIT）。
 * Copyright (c) 2009-2013 TJ Holowaychuk
 * Copyright (c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed；完整许可保留在本文件末尾。
 */
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import send from 'send';
import contentDisposition from 'content-disposition';
import onFinished from 'on-finished';
import { wrapOwnedFileNext } from './express4RequestWorkAdapter';
import { observeTrustedSendStreamWork, type SendStreamWorkOwner } from './sendStreamWorkOwner';

export type OwnedFileSendOptions = send.SendOptions & {
  headers?: Record<string, number | string | readonly string[]>;
};
export type OwnedFileCallback = (error?: NodeJS.ErrnoException) => unknown;
type SendFileArgs = [
  filename: string,
  options?: OwnedFileSendOptions | OwnedFileCallback | null,
  callback?: OwnedFileCallback,
];
type DownloadArgs = [
  filename: string,
  name?: string | OwnedFileSendOptions | OwnedFileCallback | null,
  options?: OwnedFileSendOptions | OwnedFileCallback | null,
  callback?: OwnedFileCallback,
];

/** 仅低层组件：pathname沿send契约已经URL编码，调用方仍负责路径/权限/请求准入。 */
export function createOwnedSendStream(
  req: Request,
  pathname: string,
  options: send.SendOptions,
  owner: SendStreamWorkOwner,
): send.SendStream {
  return observeTrustedSendStreamWork(send(req, pathname, options), owner);
}

// 与Express4.22.2保持同一跨平台绝对路径判断，不以本机path.isAbsolute缩窄Windows形式。
function isExpressAbsolute(filename: string): boolean {
  if (filename[0] === '/') return true;
  if (filename[1] === ':' && (filename[2] === '\\' || filename[2] === '/')) return true;
  return filename.substring(0, 2) === '\\\\';
}

/**
 * 新建独立send实例的同时保留原Express完成桥；不改res方法或全局原型。
 * 无owner直接委派原res.sendFile，原this/参数个数/返回/同步错误保持，不提前读req。
 * owner及finish须同步不抛；用户callback派生async须事前显式租约，本API不读返回Promise。
 */
export function sendOwnedFile(
  response: Response,
  owner: SendStreamWorkOwner | undefined,
  ...args: SendFileArgs
): unknown {
  if (owner === undefined) return Reflect.apply(response.sendFile, response, args);
  return sendFileWithOwner(response, owner, ...args);
}

function sendFileWithOwner(
  response: Response,
  owner: SendStreamWorkOwner,
  filename: string,
  options?: OwnedFileSendOptions | OwnedFileCallback | null,
  callback?: OwnedFileCallback,
): void {
  let done = callback;
  const req = response.req;
  const next = req.next as NextFunction;
  let opts = (options || {}) as OwnedFileSendOptions;
  if (!filename) throw new TypeError('path argument is required to res.sendFile');
  if (typeof filename !== 'string') throw new TypeError('path must be a string to res.sendFile');
  if (typeof options === 'function') {
    done = options;
    opts = {};
  }
  if (!opts.root && !isExpressAbsolute(filename))
    throw new TypeError('path must be absolute or specify root to res.sendFile');
  const file = createOwnedSendStream(req, encodeURI(filename), opts, owner);
  transferWithOwner(
    response,
    file,
    opts,
    (error) => {
      if (done) return done(error);
      if (error?.code === 'EISDIR') return wrapOwnedFileNext(req, next)();
      if (error && error.code !== 'ECONNABORTED' && error.syscall !== 'write')
        wrapOwnedFileNext(req, next)(error);
    },
    owner,
  );
}

/** 原download只设置Disposition；真实路径仍决定MIME，不调用res.attachment。 */
export function downloadOwnedFile(
  response: Response,
  owner: SendStreamWorkOwner | undefined,
  ...args: DownloadArgs
): unknown {
  if (owner === undefined) return Reflect.apply(response.download, response, args);
  const [filename, nameInput, options, callback] = args;
  let done = callback;
  let name = nameInput as string | null | undefined;
  let opts = (options || null) as OwnedFileSendOptions | null;
  if (typeof nameInput === 'function') {
    done = nameInput;
    name = null;
    opts = null;
  } else if (typeof options === 'function') {
    done = options;
    opts = null;
  }
  if (typeof nameInput === 'object' && (typeof options === 'function' || options === undefined)) {
    name = null;
    opts = nameInput;
  }
  const headers: NonNullable<OwnedFileSendOptions['headers']> = {
    'Content-Disposition': contentDisposition(name || filename),
  };
  if (opts?.headers) {
    for (const key of Object.keys(opts.headers))
      if (key.toLowerCase() !== 'content-disposition') headers[key] = opts.headers[key];
  }
  const sendOptions = Object.create(opts) as OwnedFileSendOptions;
  sendOptions.headers = headers;
  const fullPath = !sendOptions.root ? path.resolve(filename) : filename;
  return sendFileWithOwner(response, owner, fullPath, sendOptions, done);
}

function transferWithOwner(
  response: Response,
  file: send.SendStream,
  options: OwnedFileSendOptions,
  callback: OwnedFileCallback,
  owner: SendStreamWorkOwner,
): void {
  // 无流的HEAD/304也可能尚有on-finished内setImmediate callback；不能只等SendStream终结。
  const finish = owner('operation');
  if (typeof finish !== 'function') throw new TypeError('文件完成桥owner未返回有效租约');
  let bridgeReleased = false;
  const complete: OwnedFileCallback = (error) => {
    let threw = false;
    try {
      return callback(error);
    } catch (failure) {
      threw = true;
      throw failure;
    } finally {
      if (!bridgeReleased) {
        bridgeReleased = true;
        if (threw) setImmediate(finish);
        else finish();
      }
    }
  };
  let done = false;
  let streaming: boolean | undefined;
  function onaborted() {
    if (done) return;
    done = true;
    const error = new Error('Request aborted') as NodeJS.ErrnoException;
    error.code = 'ECONNABORTED';
    complete(error);
  }
  function ondirectory() {
    if (done) return;
    done = true;
    const error = new Error('EISDIR, read') as NodeJS.ErrnoException;
    error.code = 'EISDIR';
    complete(error);
  }
  function onerror(error: NodeJS.ErrnoException) {
    if (done) return;
    done = true;
    complete(error);
  }
  function onend() {
    if (done) return;
    done = true;
    complete();
  }
  function onfile() {
    streaming = false;
  }
  function onfinish(error?: NodeJS.ErrnoException | null) {
    if (error?.code === 'ECONNRESET') return onaborted();
    if (error) return onerror(error);
    if (done) return;
    setImmediate(() => {
      if (streaming !== false && !done) {
        onaborted();
        return;
      }
      if (done) return;
      done = true;
      complete();
    });
  }
  function onstream() {
    streaming = true;
  }
  // 这些是原Express发送入口本已有的listener；observer不另加error/directory监听。
  file.on('directory', ondirectory);
  file.on('end', onend);
  file.on('error', onerror);
  file.on('file', onfile);
  file.on('stream', onstream);
  onFinished(response, onfinish);
  if (options.headers) {
    file.on('headers', function (res: Response) {
      const headers = options.headers!;
      for (const key of Object.keys(headers)) res.setHeader(key, headers[key]);
    });
  }
  file.pipe(response);
}

/* Express许可原文：
(The MIT License)

Copyright (c) 2009-2014 TJ Holowaychuk <tj@vision-media.ca>
Copyright (c) 2013-2014 Roman Shtylman <shtylman+expressjs@gmail.com>
Copyright (c) 2014-2015 Douglas Christopher Wilson <doug@somethingdoug.com>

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
