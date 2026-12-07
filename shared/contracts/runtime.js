"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseObject = parseObject;
exports.parseString = parseString;
exports.parseNonEmptyString = parseNonEmptyString;
exports.parseOptionalText = parseOptionalText;
exports.parseNumber = parseNumber;
exports.parseInteger = parseInteger;
exports.parseIntegerInRange = parseIntegerInRange;
exports.parsePositiveInteger = parsePositiveInteger;
exports.parseArray = parseArray;
exports.parseOptionalValue = parseOptionalValue;
exports.parseNullableValue = parseNullableValue;
exports.parseEnum = parseEnum;
exports.parseDateTimeString = parseDateTimeString;
exports.parseSuccessResponse = parseSuccessResponse;
exports.parseMessageSuccessResponse = parseMessageSuccessResponse;
function parseObject(value, path = 'value') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${path} must be an object`);
    }
    return value;
}
function parseString(value, path = 'value') {
    if (typeof value !== 'string') {
        throw new Error(`${path} must be a string`);
    }
    return value;
}
function parseNonEmptyString(value, path = 'value') {
    const normalized = parseString(value, path).trim();
    if (!normalized) {
        throw new Error(`${path} must be a non-empty string`);
    }
    return normalized;
}
function parseOptionalText(value, path = 'value') {
    if (value === undefined || value === null) {
        return undefined;
    }
    const normalized = parseString(value, path).trim();
    return normalized ? normalized : undefined;
}
function parseNumber(value, path = 'value') {
    const normalized = typeof value === 'number'
        ? value
        : typeof value === 'string' && value.trim() !== ''
            ? Number(value)
            : Number.NaN;
    if (!Number.isFinite(normalized)) {
        throw new Error(`${path} must be a valid number`);
    }
    return normalized;
}
function parseInteger(value, path = 'value') {
    const normalized = parseNumber(value, path);
    if (!Number.isInteger(normalized)) {
        throw new Error(`${path} must be an integer`);
    }
    return normalized;
}
function parseIntegerInRange(value, min, max, path = 'value') {
    const normalized = parseInteger(value, path);
    if (normalized < min || normalized > max) {
        throw new Error(`${path} must be between ${min} and ${max}`);
    }
    return normalized;
}
function parsePositiveInteger(value, path = 'value') {
    const normalized = parseInteger(value, path);
    if (normalized < 1) {
        throw new Error(`${path} must be a positive integer`);
    }
    return normalized;
}
function parseArray(value, itemParser, path = 'value') {
    if (!Array.isArray(value)) {
        throw new Error(`${path} must be an array`);
    }
    return value.map((item, index) => itemParser(item, `${path}[${index}]`));
}
function parseOptionalValue(value, parser, path = 'value') {
    if (value === undefined) {
        return undefined;
    }
    return parser(value, path);
}
function parseNullableValue(value, parser, path = 'value') {
    if (value === null) {
        return null;
    }
    return parser(value, path);
}
function parseEnum(value, allowed, path = 'value') {
    const normalized = parseNonEmptyString(value, path);
    if (!allowed.includes(normalized)) {
        throw new Error(`${path} must be one of: ${allowed.join(', ')}`);
    }
    return normalized;
}
function parseDateTimeString(value, path = 'value') {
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
function parseSuccessResponse(value, dataParser, path = 'response') {
    const record = parseObject(value, path);
    if (record.success !== true) {
        throw new Error(`${path}.success must be true`);
    }
    const response = {
        success: true,
        data: dataParser(record.data, `${path}.data`),
    };
    const message = parseOptionalText(record.message, `${path}.message`);
    if (message !== undefined) {
        response.message = message;
    }
    return response;
}
function parseMessageSuccessResponse(value, path = 'response') {
    const record = parseObject(value, path);
    if (record.success !== true) {
        throw new Error(`${path}.success must be true`);
    }
    const response = {
        success: true,
    };
    const message = parseOptionalText(record.message, `${path}.message`);
    if (message !== undefined) {
        response.message = message;
    }
    return response;
}
//# sourceMappingURL=runtime.js.map