export interface ProductProcurementSettingsInput {
  purchaseLeadDays?: unknown;
  minOrderQty?: unknown;
  packageMultiple?: unknown;
}

interface NormalizeOptions {
  fillDefaults?: boolean;
}

export interface ResolvedRestockProcurementSettings {
  purchaseCycleDays: number;
  minOrderQty: number;
  packageMultiple: number;
}

function parseInteger(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return undefined;
  }

  return Math.round(numeric);
}

export function normalizeProductProcurementSettings(
  input: ProductProcurementSettingsInput,
  options: NormalizeOptions = {},
): Partial<{
  purchaseLeadDays: number | null;
  minOrderQty: number;
  packageMultiple: number;
}> {
  const normalized: Partial<{
    purchaseLeadDays: number | null;
    minOrderQty: number;
    packageMultiple: number;
  }> = {};

  const purchaseLeadDays = parseInteger(input.purchaseLeadDays);
  if ('purchaseLeadDays' in input || options.fillDefaults) {
    normalized.purchaseLeadDays =
      purchaseLeadDays && purchaseLeadDays > 0 ? purchaseLeadDays : null;
  }

  const minOrderQty = parseInteger(input.minOrderQty);
  if ('minOrderQty' in input || options.fillDefaults) {
    normalized.minOrderQty = Math.max(0, minOrderQty || 0);
  }

  const packageMultiple = parseInteger(input.packageMultiple);
  if ('packageMultiple' in input || options.fillDefaults) {
    normalized.packageMultiple = Math.max(1, packageMultiple || 1);
  }

  return normalized;
}

export function resolveRestockProcurementSettings(input: {
  purchaseLeadDays?: unknown;
  historicalPurchaseCycleDays?: unknown;
  minOrderQty?: unknown;
  packageMultiple?: unknown;
  minStock?: unknown;
}): ResolvedRestockProcurementSettings {
  const purchaseLeadDays = parseInteger(input.purchaseLeadDays);
  const historicalPurchaseCycleDays = parseInteger(input.historicalPurchaseCycleDays);
  const minOrderQty = parseInteger(input.minOrderQty);
  const packageMultiple = parseInteger(input.packageMultiple);
  const minStock = parseInteger(input.minStock);

  return {
    purchaseCycleDays: Math.max(1, purchaseLeadDays || historicalPurchaseCycleDays || 14),
    minOrderQty: Math.max(0, minOrderQty || minStock || 0),
    packageMultiple: Math.max(1, packageMultiple || 1),
  };
}
