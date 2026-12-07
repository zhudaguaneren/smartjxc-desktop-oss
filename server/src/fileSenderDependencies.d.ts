/** 只声明本项目自有发送器实际调用的既有精确CJS API，不补任意any或未核选项。 */
declare module 'content-disposition' {
  function contentDisposition(filename?: string): string;
  export = contentDisposition;
}

declare module 'on-finished' {
  import type { IncomingMessage, ServerResponse } from 'node:http';
  function onFinished<T extends IncomingMessage | ServerResponse>(
    message: T,
    listener: (error: NodeJS.ErrnoException | null, message: T) => void,
  ): T;
  export = onFinished;
}

/** 静态目录原URL与HTML安全编码使用既有锁版本的最小CJS API。 */
declare module 'encodeurl' {
  function encodeUrl(value: string): string;
  export = encodeUrl;
}

declare module 'escape-html' {
  function escapeHtml(value: string): string;
  export = escapeHtml;
}

declare module 'parseurl' {
  import type { IncomingMessage } from 'node:http';
  import type { UrlWithStringQuery } from 'node:url';

  type UrlRequest = Pick<IncomingMessage, 'url'> & { originalUrl?: string };
  function parseUrl(request: UrlRequest): UrlWithStringQuery | undefined;
  namespace parseUrl {
    function original(request: UrlRequest): UrlWithStringQuery | undefined;
  }
  export = parseUrl;
}
