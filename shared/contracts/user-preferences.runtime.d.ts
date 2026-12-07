type PreferenceTree = Record<string, unknown>;
export declare function normalizeUserPreferenceInput(input: unknown): PreferenceTree;
export declare function resolveUserPreferences<T extends Record<string, unknown>>(systemDefaults: T, userOverrides: Record<string, unknown> | null | undefined): T;
export {};
