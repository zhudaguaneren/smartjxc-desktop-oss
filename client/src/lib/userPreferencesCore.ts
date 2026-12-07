import preferenceSchema from '../../../shared/contracts/user-preferences.schema.json';
import {
  normalizeUserPreferenceInput as sharedNormalizeUserPreferenceInput,
  resolveUserPreferences as sharedResolveUserPreferences,
} from '../../../shared/contracts/user-preferences';
import type { FormEnterKeyBehavior } from './formBehaviorPreferences';

export interface UserPreferences {
  [key: string]: unknown;
  layout: { defaultHomePage: string; contentDensity: string };
  behavior: { enterKeyBehavior: FormEnterKeyBehavior };
  accessibility: {
    fontScale: number;
    highContrastMode: boolean;
  };
}
export type UserPreferenceOverrides = Record<string, unknown>;
export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  layout: {
    defaultHomePage: preferenceSchema.layout.defaultHomePage[0],
    contentDensity: preferenceSchema.layout.contentDensity[0],
  },
  behavior: {
    enterKeyBehavior: preferenceSchema.behavior
      .enterKeyBehavior[0] as FormEnterKeyBehavior,
  },
  accessibility: {
    fontScale: preferenceSchema.accessibility.fontScale[0],
    highContrastMode: false,
  },
};

const normalizeUserPreferenceInput = sharedNormalizeUserPreferenceInput;
const resolveUserPreferences = sharedResolveUserPreferences;
export { normalizeUserPreferenceInput, resolveUserPreferences };
