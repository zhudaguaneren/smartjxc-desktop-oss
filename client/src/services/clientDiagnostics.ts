import {
  CLIENT_DIAGNOSTIC_ERROR_NAMES, CLIENT_DIAGNOSTIC_MAX_FRAMES, CLIENT_DIAGNOSTIC_PAGES,
  isClientDiagnosticAsset, parseClientDiagnostic,
  type ClientDiagnosticErrorName, type ClientDiagnosticFrame, type ClientDiagnosticPage,
} from '../../../shared/contracts/client-diagnostics';
import { getSessionScope, getUserAuthority, isSessionCurrent, subscribeSessionChange } from '../lib/sessionBoundary';
import { useUserStore } from '../stores/userStore';

const DUPLICATE_WINDOW_MS = 60_000;
const RATE_WINDOW_MS = 5 * 60_000;
const MAX_ATTEMPTS = 10;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const recentEvents = new Map<string, number>();
let attemptTimes: number[] = [];
type PendingRequest = { controller: AbortController; timeout?: ReturnType<typeof setTimeout> };
const pendingRequests = new Set<PendingRequest>();

subscribeSessionChange(() => {
  // 通知早于 store 写入新身份；这里只失效旧工作，不读取新账号或凭证。
  recentEvents.clear();
  attemptTimes = [];
  for (const pending of pendingRequests) {
    try {
      clearTimeout(pending.timeout);
      pending.controller.abort();
    } catch { /* 诊断失败不得影响登录或退出。 */ }
  }
  pendingRequests.clear();
});

function getPage(pathname: string): ClientDiagnosticPage | null {
  if (typeof pathname !== 'string' || pathname.length > 1024 || /[?#\\]/.test(pathname)) return null;
  const path = pathname.replace(/\/$/, '');
  const page = path.slice(1) as ClientDiagnosticPage;
  if (path.startsWith('/') && page !== 'other' && CLIENT_DIAGNOSTIC_PAGES.includes(page)) return page;
  if (/^\/purchase\/(?:create|report|[1-9]\d*)$/.test(path)) return 'purchase';
  if (/^\/sales\/(?:create|report|reconciliation|[1-9]\d*)$/.test(path)) return 'sales';
  if (/^\/quotes\/(?:create|edit\/[1-9]\d*|[1-9]\d*)$/.test(path)) return 'quotes';
  if (/^\/deliveries\/(?:create|[1-9]\d*)$/.test(path)) return 'deliveries';
  if (path === '/customer-funds') return 'finance';
  return null;
}

function getFrames(rawStack: unknown, origin: string): ClientDiagnosticFrame[] {
  if (typeof rawStack !== 'string') return [];
  const frames: ClientDiagnosticFrame[] = [];
  // 先限制字符，再限制 UTF-8 字节数，避免多字节内容或巨型输入放大解析成本。
  const boundedBytes = new TextEncoder().encode(rawStack.slice(0, 16 * 1024)).subarray(0, 16 * 1024);
  const lines = new TextDecoder().decode(boundedBytes).split('\n');
  for (const line of lines) {
    const match = /^\s*(?:at\s+(?:[^()\r\n]*\s+\()?|[^@\r\n]*@)?(https?:\/\/[^\s()]+):([0-9]{1,8}):([0-9]{1,8})\)?\s*$/.exec(line);
    if (!match) continue;
    try {
      const url = new URL(match[1]);
      const lineNumber = Number(match[2]);
      const column = Number(match[3]);
      if (url.origin !== origin || url.username || url.password || url.search || url.hash
        || !isClientDiagnosticAsset(url.pathname)
        || lineNumber < 1 || lineNumber > 10_000_000 || column < 1 || column > 10_000_000) continue;
      frames.push({ asset: url.pathname, line: lineNumber, column });
      if (frames.length === CLIENT_DIAGNOSTIC_MAX_FRAMES) break;
    } catch { /* 非法位置直接丢弃，不回退到原始堆栈。 */ }
  }
  return frames;
}

function createEventId(): string | null {
  const crypto = window.crypto;
  try {
    if (typeof crypto?.randomUUID === 'function') {
      const id = crypto.randomUUID();
      if (UUID_V4.test(id)) return id;
    }
  } catch { /* HTTP 部署仍可使用安全随机字节生成 UUID。 */ }
  if (typeof crypto?.getRandomValues !== 'function') return null;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 管理端渲染诊断独立发送；失败静默，不经过请求拦截器或日志工具形成循环。 */
export async function reportClientRenderError(error: unknown, diagnosticPathname?: string): Promise<void> {
  let pending: PendingRequest | undefined;
  try {
    if (typeof window === 'undefined') return;
    const scope = getSessionScope();
    const { user, token, aiSessionRevision } = useUserStore.getState();
    if (!scope || !token || !user || aiSessionRevision !== scope.revision
      || user.id !== scope.userId || getUserAuthority(user) !== scope.authority) return;

    const page = getPage(diagnosticPathname ?? window.location.pathname);
    if (!page) return;
    const origin = window.location.origin;
    // 与业务 API 保持 /api 前缀，禁止环境配置把凭证带到其他源。
    const endpoint = new URL('/api/logs/client-errors', origin);
    if (!/^https?:$/.test(endpoint.protocol) || endpoint.origin !== origin) return;
    const source = error !== null && (typeof error === 'object' || typeof error === 'function')
      ? error as { name?: unknown; stack?: unknown } : null;
    const rawName = source?.name;
    const errorName: ClientDiagnosticErrorName = typeof rawName === 'string'
      && CLIENT_DIAGNOSTIC_ERROR_NAMES.includes(rawName as ClientDiagnosticErrorName)
      ? rawName as ClientDiagnosticErrorName : 'UnknownError';
    const frames = getFrames(source?.stack, origin);
    const isCapturedSessionCurrent = () => isSessionCurrent(scope)
      && useUserStore.getState().aiSessionRevision === scope.revision
      && useUserStore.getState().token === token;
    if (!isCapturedSessionCurrent()) return;

    const now = performance.now();
    const fingerprint = JSON.stringify({ page, errorName, frames });
    for (const [key, at] of recentEvents) if (now - at >= DUPLICATE_WINDOW_MS) recentEvents.delete(key);
    attemptTimes = attemptTimes.filter(at => now - at < RATE_WINDOW_MS);
    if (recentEvents.has(fingerprint) || attemptTimes.length >= MAX_ATTEMPTS) return;
    // 失败也占用预算，不因重试或同会话令牌刷新退还额度。
    recentEvents.set(fingerprint, now);
    attemptTimes.push(now);
    const eventId = createEventId();
    if (!eventId) return;
    const payload = parseClientDiagnostic({ eventId, kind: 'render', page, errorName, frames });
    if (!payload || !isCapturedSessionCurrent()) return;

    pending = { controller: new AbortController() };
    const controller = pending.controller;
    pendingRequests.add(pending);
    pending.timeout = setTimeout(() => {
      try { controller.abort(); } catch { /* 不向页面传播浏览器取消异常。 */ }
    }, 3000);
    await fetch(endpoint.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload), signal: controller.signal,
      // Fetch 规范会将非 cors 的 no-referrer POST 的 Origin 置为 null；cors 保留来源，仍由上方同源地址校验与禁止重定向约束去向。
      referrerPolicy: 'no-referrer', mode: 'cors', redirect: 'error', cache: 'no-store', credentials: 'omit',
    });
  } catch {
    // 网络、存储、属性读取或浏览器能力异常都不得影响错误边界的恢复操作。
  } finally {
    if (pending) {
      pendingRequests.delete(pending);
      try { clearTimeout(pending.timeout); } catch { /* 不向页面传播清理异常。 */ }
    }
  }
}
