export type ValueParser<T> = (value: unknown, path?: string) => T;
export interface ApiSuccessResponse<T> {
    success: true;
    message?: string;
    data: T;
}
export interface ApiMessageSuccessResponse {
    success: true;
    message?: string;
}
export declare function parseObject(value: unknown, path?: string): Record<string, unknown>;
export declare function parseString(value: unknown, path?: string): string;
export declare function parseNonEmptyString(value: unknown, path?: string): string;
export declare function parseOptionalText(value: unknown, path?: string): string | undefined;
export declare function parseNumber(value: unknown, path?: string): number;
export declare function parseInteger(value: unknown, path?: string): number;
export declare function parseIntegerInRange(value: unknown, min: number, max: number, path?: string): number;
export declare function parsePositiveInteger(value: unknown, path?: string): number;
export declare function parseArray<T>(value: unknown, itemParser: (value: unknown, path: string) => T, path?: string): T[];
export declare function parseOptionalValue<T>(value: unknown, parser: (value: unknown, path: string) => T, path?: string): T | undefined;
export declare function parseNullableValue<T>(value: unknown, parser: (value: unknown, path: string) => T, path?: string): T | null;
export declare function parseEnum<T extends readonly string[]>(value: unknown, allowed: T, path?: string): T[number];
export declare function parseDateTimeString(value: unknown, path?: string): string;
export declare function parseSuccessResponse<T>(value: unknown, dataParser: (value: unknown, path: string) => T, path?: string): ApiSuccessResponse<T>;
export declare function parseMessageSuccessResponse(value: unknown, path?: string): ApiMessageSuccessResponse;
//# sourceMappingURL=runtime.d.ts.map