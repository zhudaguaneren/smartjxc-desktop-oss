import { RETIRED_ADVANCE_DELIVERY_TABLES, RETIRED_COMPREHENSIVE_ORDER_AND_FUND_TABLES } from './retiredBusinessTablePolicy';

// 每个持久模型必须在此声明备份范围和重置策略；凭证与任务记录显式排除。
export type BackupDataScope = 'full' | 'basic' | 'business';
type ResetPolicy = 'business' | 'factory' | 'identity';
const included = <K extends string>(
  key: K,
  model: string,
  group: 'basic' | 'business' | 'config',
  reset: ResetPolicy,
  resetOrder: number,
) => ({ key, model, group, reset, resetOrder });

// 顺序也是 JSON 恢复顺序。依赖校验先完成，凭证始终不从备份恢复。
export const BACKUP_TABLES = [
  included('categories', 'Category', 'basic', 'factory', 35),
  included('products', 'Product', 'basic', 'factory', 34),
  included('suppliers', 'Supplier', 'basic', 'factory', 36),
  included('customers', 'Customer', 'basic', 'factory', 38),
  included('users', 'User', 'basic', 'identity', 39),
  included('productSuppliers', 'ProductSupplier', 'basic', 'factory', 31),
  included('supplierCategories', 'SupplierCategory', 'basic', 'factory', 32),
  included('customerAddresses', 'CustomerAddress', 'basic', 'factory', 33),
  included('customerProductPrices', 'CustomerProductPrice', 'basic', 'factory', 29),
  included('userPreferences', 'UserPreference', 'basic', 'factory', 30),
  included('purchaseOrders', 'PurchaseOrder', 'business', 'business', 19),
  included('purchaseItems', 'PurchaseItem', 'business', 'business', 18),
  included('salesOrders', 'SalesOrder', 'business', 'business', 21),
  included('salesItems', 'SalesItem', 'business', 'business', 20),
  included('stockLogs', 'StockLog', 'business', 'business', 22),
  included('stockAdjustmentRequests', 'StockAdjustmentRequest', 'business', 'business', -21),
  included('stocktakes', 'Stocktake', 'business', 'business', 4),
  included('stocktakeItems', 'StocktakeItem', 'business', 'business', 3),
  included('financeLogs', 'FinanceLog', 'business', 'business', 23),
  included('financePaymentRequests', 'FinancePaymentRequest', 'business', 'business', 16),
  included('quotes', 'Quote', 'business', 'business', 26),
  included('quoteItems', 'QuoteItem', 'business', 'business', 25),
  included('deliveryOrders', 'DeliveryOrder', 'business', 'business', 14),
  included('deliveryItems', 'DeliveryItem', 'business', 'business', 13),
  included('orderCounters', 'OrderCounter', 'business', 'business', 28),
  included('systemLogs', 'SystemLog', 'business', 'factory', 24),
  included('systemConfigs', 'SystemConfig', 'config', 'factory', 40),
] as const;

export type BackupDataKey = (typeof BACKUP_TABLES)[number]['key'];
export const EXCLUDED_MODELS = [
  {
    model: 'ApiAccessKey',
    reason: '凭证禁止备份迁移，恢复及重置时撤销',
    reset: 'business',
    resetOrder: 0,
  },
  {
    model: 'BackupLog',
    reason: '备份任务记录不属于业务快照，出厂重置清理记录并保留文件',
    reset: 'factory',
    resetOrder: 41,
  },
] as const;
export const DATA_LIFECYCLE = [...BACKUP_TABLES, ...EXCLUDED_MODELS];
export const BACKUP_VERSION = '1.9';

export const COMPREHENSIVE_BACKUP_TABLES = RETIRED_COMPREHENSIVE_ORDER_AND_FUND_TABLES;
export const COMPREHENSIVE_BACKUP_KEYS: readonly string[] = COMPREHENSIVE_BACKUP_TABLES.map(
  (policy) => policy.key,
);

const retiredBackupKeys = new Set<string>(
  [...RETIRED_COMPREHENSIVE_ORDER_AND_FUND_TABLES, ...RETIRED_ADVANCE_DELIVERY_TABLES].map(({ key }) => key),
);

export const getBackupTables = (scope: BackupDataScope) =>
  BACKUP_TABLES.filter(
    (policy) =>
      !retiredBackupKeys.has(policy.key) &&
      (scope === 'full' || policy.group === 'config' || policy.group === scope),
  );

export const getResetModelNames = (scope: 'business' | 'factory'): string[] =>
  DATA_LIFECYCLE.filter((policy) =>
    scope === 'business' ? policy.reset === 'business' : policy.reset !== 'identity',
  )
    .sort((a, b) => a.resetOrder - b.resetOrder)
    .map((policy) => policy.model);

export const assertDataLifecycleCoverage = (modelNames: string[]): void => {
  const policies = DATA_LIFECYCLE.map((policy) => policy.model);
  const missing = modelNames.filter((model) => !policies.includes(model));
  const extra = policies.filter((model) => !modelNames.includes(model));
  if (missing.length || extra.length || new Set(policies).size !== policies.length) {
    throw new Error(
      `数据生命周期登记不完整：未登记 ${missing.join(', ')}；模型不存在 ${extra.join(', ')}`,
    );
  }
};
