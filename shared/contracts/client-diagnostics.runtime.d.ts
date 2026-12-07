/** 诊断只接收固定分类与编译资源位置，不传错误消息、业务数据或完整 URL。 */
export declare const CLIENT_DIAGNOSTIC_PAGES: readonly ["dashboard", "todo", "products", "categories", "suppliers", "customers", "purchase", "sales", "advance-deliveries", "quotes", "deliveries", "stock", "finance", "users", "settings", "preferences", "database", "logs", "ai-analysis", "guide", "about", "other"];
export declare const CLIENT_DIAGNOSTIC_ERROR_NAMES: readonly ["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "EvalError", "AggregateError", "UnknownError"];
export type ClientDiagnosticKind = 'render' | 'unhandled-error' | 'unhandled-rejection';
export type ClientDiagnosticPage = typeof CLIENT_DIAGNOSTIC_PAGES[number];
export type ClientDiagnosticErrorName = typeof CLIENT_DIAGNOSTIC_ERROR_NAMES[number];
export interface ClientDiagnosticFrame {
    asset: string;
    line: number;
    column: number;
}
export interface ClientDiagnostic {
    eventId: string;
    kind: ClientDiagnosticKind;
    page: ClientDiagnosticPage;
    errorName: ClientDiagnosticErrorName;
    frames: ClientDiagnosticFrame[];
}
export declare const CLIENT_DIAGNOSTIC_MAX_FRAMES = 8;
export declare const isClientDiagnosticAsset: (value: unknown) => value is string;
/** 严格白名单；多余字段直接拒绝，避免后续维护误把敏感原始字段写入日志。 */
export declare function parseClientDiagnostic(value: unknown): ClientDiagnostic | null;
