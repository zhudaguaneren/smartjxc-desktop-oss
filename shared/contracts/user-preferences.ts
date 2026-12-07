import preferenceSchema from './user-preferences.schema.json';

type PreferenceTree = Record<string, unknown>;

function isPlainObject(value: unknown): value is PreferenceTree {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeUserPreferenceInput(input: unknown): PreferenceTree {
  if (!isPlainObject(input)) return {};
  const result: PreferenceTree = {};
  for (const [group, fields] of Object.entries(preferenceSchema)) {
    const source = isPlainObject(input[group]) ? input[group] : {};
    const normalized: PreferenceTree = {};
    for (const [key, allowed] of Object.entries(fields)) {
      const value = source[key];
      if ((allowed as readonly unknown[]).includes(value)) normalized[key] = value;
    }
    // 旧的表格密度合并到界面密度，已有界面密度优先。
    if (
      group === 'layout' &&
      normalized.contentDensity === undefined &&
      isPlainObject(input.table)
    ) {
      if (
        (preferenceSchema.layout.contentDensity as readonly unknown[]).includes(input.table.density)
      ) {
        normalized.contentDensity = input.table.density;
      }
    }
    // 旧的“下一字段但不自动聚焦”等同于不接管回车。
    if (
      group === 'behavior' &&
      (source.enterKeyBehavior === undefined || source.enterKeyBehavior === 'next') &&
      source.autoFocusNextField === false
    ) {
      normalized.enterKeyBehavior = 'noop';
    }
    if (Object.keys(normalized).length) result[group] = normalized;
  }
  return result;
}

export function resolveUserPreferences<T extends Record<string, unknown>>(
  systemDefaults: T,
  userOverrides: Record<string, unknown> | null | undefined,
): T {
  const normalized = normalizeUserPreferenceInput(userOverrides);
  return Object.fromEntries(
    Object.entries(systemDefaults).map(([group, defaults]) => [
      group,
      {
        ...(isPlainObject(defaults) ? defaults : {}),
        ...(isPlainObject(normalized[group]) ? normalized[group] : {}),
      },
    ]),
  ) as T;
}
