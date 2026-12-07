"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isClientDiagnosticAsset = exports.CLIENT_DIAGNOSTIC_MAX_FRAMES = exports.CLIENT_DIAGNOSTIC_ERROR_NAMES = exports.CLIENT_DIAGNOSTIC_PAGES = void 0;
exports.parseClientDiagnostic = parseClientDiagnostic;
/** 诊断只接收固定分类与编译资源位置，不传错误消息、业务数据或完整 URL。 */
exports.CLIENT_DIAGNOSTIC_PAGES = [
    'dashboard', 'todo', 'products', 'categories', 'suppliers', 'customers',
    'purchase', 'sales', 'advance-deliveries', 'quotes', 'deliveries', 'stock',
    'finance', 'users', 'settings', 'preferences', 'database', 'logs',
    'ai-analysis', 'guide', 'about', 'other',
];
exports.CLIENT_DIAGNOSTIC_ERROR_NAMES = [
    'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError',
    'URIError', 'EvalError', 'AggregateError', 'UnknownError',
];
exports.CLIENT_DIAGNOSTIC_MAX_FRAMES = 8;
const isClientDiagnosticAsset = (value) => typeof value === 'string' && /^\/assets\/[A-Za-z0-9_-]{1,120}\.js$/.test(value);
exports.isClientDiagnosticAsset = isClientDiagnosticAsset;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const hasExactKeys = (value, keys) => {
    const actual = Reflect.ownKeys(value);
    return actual.length === keys.length && actual.every((key) => {
        if (typeof key !== 'string' || !keys.includes(key))
            return false;
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, 'value');
    });
};
const isPosition = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 10000000;
/** 严格白名单；多余字段直接拒绝，避免后续维护误把敏感原始字段写入日志。 */
function parseClientDiagnostic(value) {
    try {
        if (!isRecord(value) || !hasExactKeys(value, ['eventId', 'kind', 'page', 'errorName', 'frames']))
            return null;
        const { eventId, kind, page, errorName, frames: inputFrames } = value;
        if (typeof eventId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId))
            return null;
        if (kind !== 'render' && kind !== 'unhandled-error' && kind !== 'unhandled-rejection')
            return null;
        if (typeof page !== 'string' || !exports.CLIENT_DIAGNOSTIC_PAGES.includes(page))
            return null;
        if (typeof errorName !== 'string' || !exports.CLIENT_DIAGNOSTIC_ERROR_NAMES.includes(errorName))
            return null;
        if (!Array.isArray(inputFrames) || inputFrames.length > exports.CLIENT_DIAGNOSTIC_MAX_FRAMES)
            return null;
        const frames = [];
        for (const frame of inputFrames) {
            if (!isRecord(frame) || !hasExactKeys(frame, ['asset', 'line', 'column']))
                return null;
            const { asset, line, column } = frame;
            if (!(0, exports.isClientDiagnosticAsset)(asset) || !isPosition(line) || !isPosition(column))
                return null;
            frames.push({ asset, line, column });
        }
        return {
            eventId,
            kind,
            page: page,
            errorName: errorName,
            frames,
        };
    }
    catch {
        return null;
    }
}
