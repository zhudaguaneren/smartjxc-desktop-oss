import UserPreference from '../models/UserPreference';
import preferenceSchema from '../../../shared/contracts/user-preferences.schema.json';
import {
  normalizeUserPreferenceInput as sharedNormalizeUserPreferenceInput,
  resolveUserPreferences as sharedResolveUserPreferences,
} from '../../../shared/contracts/user-preferences.runtime';

export const DISPLAY_PREFERENCES_CATEGORY = 'display_preferences';
export const DEFAULT_USER_PREFERENCES = {
  layout: {
    defaultHomePage: preferenceSchema.layout.defaultHomePage[0],
    contentDensity: preferenceSchema.layout.contentDensity[0],
  },
  behavior: { enterKeyBehavior: preferenceSchema.behavior.enterKeyBehavior[0] },
  accessibility: {
    fontScale: preferenceSchema.accessibility.fontScale[0],
    highContrastMode: false,
  },
};

type PreferenceTree = Record<string, unknown>;

const normalizeUserPreferenceInput = sharedNormalizeUserPreferenceInput;
const resolveUserPreferences = sharedResolveUserPreferences;
export { normalizeUserPreferenceInput, resolveUserPreferences };

export async function getSystemDisplayDefaults() {
  return DEFAULT_USER_PREFERENCES;
}

export async function getUserPreferenceBundle(userId: number) {
  const systemDefaults = await getSystemDisplayDefaults();
  const preference = await UserPreference.findOne({
    where: {
      userId,
      category: DISPLAY_PREFERENCES_CATEGORY,
    },
  });
  const userOverrides = normalizeUserPreferenceInput(preference?.getParsedPreferences());

  return {
    systemDefaults,
    userOverrides,
    resolvedPreferences: resolveUserPreferences(systemDefaults, userOverrides),
  };
}

export async function saveUserPreferenceBundle(
  userId: number,
  userOverrides: PreferenceTree,
  updatedBy: number,
) {
  const normalizedOverrides = normalizeUserPreferenceInput(userOverrides);

  await UserPreference.upsert({
    userId,
    category: DISPLAY_PREFERENCES_CATEGORY,
    preferencesJson: JSON.stringify(normalizedOverrides),
    updatedBy,
  });

  return getUserPreferenceBundle(userId);
}

export async function resetUserPreferenceBundle(userId: number) {
  await UserPreference.destroy({
    where: {
      userId,
      category: DISPLAY_PREFERENCES_CATEGORY,
    },
  });

  return getUserPreferenceBundle(userId);
}
