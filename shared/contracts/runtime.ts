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

export function parseObject(value: unknown, path = 'value'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }

  return value as Record<string, unknown>;
}

export function parseString(value: unknown, path = 'value'): string {
  if (typeof value !== 'string') {
    throw new Error(`${path} must be a string`);
  }

  return value;
}

export function parseNonEmptyString(value: unknown, path = 'value'): string {
  const normalized = parseString(value, path).trim();
  if (!normalized) {
    throw new Error(`${path} must be a non-empty string`);
  }

  return normalized;
}

export function parseOptionalText(value: unknown, path = 'value'): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  const normalized = parseString(value, path).trim();
  return normalized ? normalized : undefined;
}

export function parseNumber(value: unknown, path = 'value'): number {
  const normalized =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;

  if (!Number.isFinite(normalized)) {
    throw new Error(`${path} must be a valid number`);
  }

  return normalized;
}

export function parseInteger(value: unknown, path = 'value'): number {
  const normalized = parseNumber(value, path);
  if (!Number.isInteger(normalized)) {
    throw new Error(`${path} must be an integer`);
  }

  return normalized;
}

export function parseIntegerInRange(
  value: unknown,
  min: number,
  max: number,
  path = 'value',
): number {
  const normalized = parseInteger(value, path);
  if (normalized < min || normalized > max) {
    throw new Error(`${path} must be between ${min} and ${max}`);
  }

  return normalized;
}

export function parsePositiveInteger(value: unknown, path = 'value'): number {
  const normalized = parseInteger(value, path);
  if (normalized < 1) {
    throw new Error(`${path} must be a positive integer`);
  }

  return normalized;
}

export function parseArray<T>(
  value: unknown,
  itemParser: (value: unknown, path: string) => T,
  path = 'value',
): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`${path} must be an array`);
  }

  return value.map((item, index) => itemParser(item, `${path}[${index}]`));
}

export function parseOptionalValue<T>(
  value: unknown,
  parser: (value: unknown, path: string) => T,
  path = 'value',
): T | undefined {
  if (value === undefined) {
    return undefined;
  }

  return parser(value, path);
}

export function parseNullableValue<T>(
  value: unknown,
  parser: (value: unknown, path: string) => T,
  path = 'value',
): T | null {
  if (value === null) {
    return null;
  }

  return parser(value, path);
}

export function parseEnum<T extends readonly string[]>(
  value: unknown,
  allowed: T,
  path = 'value',
): T[number] {
  const normalized = parseNonEmptyString(value, path);
  if (!allowed.includes(normalized)) {
    throw new Error(`${path} must be one of: ${allowed.join(', ')}`);
  }

  return normalized as T[number];
}

export function parseDateTimeString(value: unknown, path = 'value'): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error(`${path} must be a valid date`);
    }

    return value.toISOString();
  }

  const normalized = parseNonEmptyString(value, path);
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${path} must be a valid date string`);
  }

  return parsed.toISOString();
}

export function parseSuccessResponse<T>(
  value: unknown,
  dataParser: (value: unknown, path: string) => T,
  path = 'response',
): ApiSuccessResponse<T> {
  const record = parseObject(value, path);
  if (record.success !== true) {
    throw new Error(`${path}.success must be true`);
  }

  const response: ApiSuccessResponse<T> = {
    success: true,
    data: dataParser(record.data, `${path}.data`),
  };

  const message = parseOptionalText(record.message, `${path}.message`);
  if (message !== undefined) {
    response.message = message;
  }

  return response;
}

export function parseMessageSuccessResponse(
  value: unknown,
  path = 'response',
): ApiMessageSuccessResponse {
  const record = parseObject(value, path);
  if (record.success !== true) {
    throw new Error(`${path}.success must be true`);
  }

  const response: ApiMessageSuccessResponse = {
    success: true,
  };

  const message = parseOptionalText(record.message, `${path}.message`);
  if (message !== undefined) {
    response.message = message;
  }

  return response;
}
