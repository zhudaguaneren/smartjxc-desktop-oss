"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeUserPreferenceInput = normalizeUserPreferenceInput;
exports.resolveUserPreferences = resolveUserPreferences;
const user_preferences_schema_json_1 = __importDefault(require("./user-preferences.schema.json"));
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function normalizeUserPreferenceInput(input) {
    if (!isPlainObject(input))
        return {};
    const result = {};
    for (const [group, fields] of Object.entries(user_preferences_schema_json_1.default)) {
        const source = isPlainObject(input[group]) ? input[group] : {};
        const normalized = {};
        for (const [key, allowed] of Object.entries(fields)) {
            const value = source[key];
            if (allowed.includes(value))
                normalized[key] = value;
        }
        // 旧的表格密度合并到界面密度，已有界面密度优先。
        if (group === 'layout' &&
            normalized.contentDensity === undefined &&
            isPlainObject(input.table)) {
            if (user_preferences_schema_json_1.default.layout.contentDensity.includes(input.table.density)) {
                normalized.contentDensity = input.table.density;
            }
        }
        // 旧的“下一字段但不自动聚焦”等同于不接管回车。
        if (group === 'behavior' &&
            (source.enterKeyBehavior === undefined || source.enterKeyBehavior === 'next') &&
            source.autoFocusNextField === false) {
            normalized.enterKeyBehavior = 'noop';
        }
        if (Object.keys(normalized).length)
            result[group] = normalized;
    }
    return result;
}
function resolveUserPreferences(systemDefaults, userOverrides) {
    const normalized = normalizeUserPreferenceInput(userOverrides);
    return Object.fromEntries(Object.entries(systemDefaults).map(([group, defaults]) => [
        group,
        {
            ...(isPlainObject(defaults) ? defaults : {}),
            ...(isPlainObject(normalized[group]) ? normalized[group] : {}),
        },
    ]));
}
