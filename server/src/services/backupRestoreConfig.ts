import { RETIRED_ADVANCE_DELIVERY_TABLES } from './retiredBusinessTablePolicy';
import {
  MUTATION_REQUEST_ACTIONS,
  PURCHASE_CREATION_MUTATION_ACTION,
  SALES_CREATION_MUTATION_ACTION,
  isCreationMutationAction,
  isCreationMutationResult,
  isValidMutationResult,
  type CreationMutationAction,
  type MutationRequestAction,
} from './mutationRequestRules';
import Decimal from 'decimal.js';
import { isDeepStrictEqual } from 'node:util';
import { normalizePaymentAmount } from '../utils/paymentAmount';
import { standaloneSqliteBusinessManifest } from '../config/standaloneSqliteBusinessCatalog';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import {
  parseLegacySalesPurchaseBackupLinks,
  type LegacySalesPurchaseCostLink,
} from './legacySalesPurchaseBackupLinks';

import {
  BACKUP_VERSION,
  COMPREHENSIVE_BACKUP_KEYS,
  getBackupTables,
  type BackupDataScope,
  type BackupDataKey,
} from './dataLifecycleRegistry';
export type { BackupDataScope, BackupDataKey } from './dataLifecycleRegistry';

type BackupDataFile = {
  version?: unknown;
  edition?: unknown;
  formatVersion?: unknown;
  schemaVersion?: unknown;
  applicationVersion?: unknown;
  createdAt?: unknown;
  dataScope?: unknown;
  data?: Record<string, unknown>;
};

const desktopBackupHeader = {
  edition: 'smartjxc-desktop',
  formatVersion: 1,
  schemaVersion: standaloneSqliteBusinessManifest.length,
} as const;
const applicationVersionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

export function createBackupEditionMetadata() {
  if (!getBoundStandaloneSqliteSequelize()) return {};
  const { version } = require('../../package.json') as { version?: unknown };
  if (typeof version !== 'string' || !applicationVersionPattern.test(version)) {
    throw new Error('无法识别单机备份的应用版本');
  }
  return { ...desktopBackupHeader, applicationVersion: version };
}

export const normalizeBackupDataScope = (value: unknown): BackupDataScope => {
  if (value === 'basic' || value === 'business') {
    return value;
  }
  return 'full';
};

const RETIRED_AI_BACKUP_KEYS = ['aiRestockBatches', 'aiRecommendations'] as const;
export const LEGACY_SALES_PURCHASE_BACKUP_KEYS = [
  'salesPurchaseLinks',
  'salesPurchaseRequests',
] as const;

export const RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS: readonly string[] = RETIRED_ADVANCE_DELIVERY_TABLES.map(({ key }) => key);

const optionalBusinessKeys = new Set<string>([
  ...LEGACY_SALES_PURCHASE_BACKUP_KEYS,
  ...RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS,
]);

export const getRequiredBackupKeys = (dataScope: BackupDataScope): BackupDataKey[] =>
  getBackupTables(dataScope)
    .map(({ key }) => key)
    .filter((key) => !optionalBusinessKeys.has(key));

export const BASIC_BACKUP_WITH_BUSINESS_TABLES =
  '基础数据备份不能携带库存调整、盘点、AI、综合订单或机动费业务表';

const RETIRED_COMPREHENSIVE_ORDER_AND_FUND_BACKUP_KEYS = COMPREHENSIVE_BACKUP_KEYS.flatMap((key) => [
  key,
  key.replace(/[A-Z]/g, (letter) => '_' + letter.toLowerCase()),
]);
export const RETIRED_COMPREHENSIVE_ORDER_AND_FUND_SALE_TYPES = ['customer_fund', 'customer_fund_overage'] as const;
export const RETIRED_COMPREHENSIVE_ORDER_AND_FUND_FINANCE_REFS = [
  'customer_fund_cash',
  'customer_fund_cash_reversal',
] as const;
export const RETIRED_COMPREHENSIVE_ORDER_AND_FUND_STOCK_REFS = [
  'customer_fund_delivery',
  'customer_fund_delivery_return',
] as const;
const RETIRED_COMPREHENSIVE_ORDER_AND_FUND_BACKUP_REASON = '备份文件包含已退役的综合订单或客户机动费数据，已拒绝处理';

const containsBackupRow = (rows: unknown, matches: (row: Record<string, unknown>) => boolean) =>
  Array.isArray(rows) &&
  rows.some(
    (row: unknown) =>
      row !== null &&
      typeof row === 'object' &&
      !Array.isArray(row) &&
      matches(row as Record<string, unknown>),
  );

// 只检查采销订单头；普通送货待送、成本待处理和共享盘点复核状态另有合法语义。
const getRetiredOrderInputReason = (data: Record<string, unknown>): string | undefined => {
  const salesStatuses = [
    'draft',
    'in_progress',
    'completed',
    'partially_returned',
    'fully_returned',
    'cancelled',
  ];
  const purchaseStatuses = [
    'draft',
    'completed',
    'partially_returned',
    'fully_returned',
    'cancelled',
  ];
  for (const [keys, statuses] of [
    [['salesOrders', 'sales_orders'], salesStatuses],
    [['purchaseOrders', 'purchase_orders'], purchaseStatuses],
  ] as const) {
    for (const key of keys) {
      if (
        containsBackupRow(
          data[key],
          (row) =>
            row.status !== undefined &&
            (typeof row.status !== 'string' || !statuses.includes(row.status)),
        )
      ) {
        return '备份文件包含已退役或无效的采销订单头状态，已拒绝恢复';
      }
    }
  }
  for (const key of ['salesOrders', 'sales_orders']) {
    if (
      containsBackupRow(data[key], (row) =>
        ['linkedPurchaseDraftJson', 'linked_purchase_draft_json', 'linkedPurchaseDraft'].some(
          (field) => row[field] !== undefined && row[field] !== null,
        ),
      )
    ) {
      return '备份文件包含已退役的销售内嵌采购草稿，已拒绝恢复';
    }
  }
  return undefined;
};

const isBackupMarker = (value: unknown, markers: readonly string[]) =>
  typeof value === 'string' && markers.includes(value.trim().toLowerCase());

export const getRetiredComprehensiveOrderAndFundBackupReason = (
  data: Record<string, unknown>,
  dataScope: BackupDataScope,
): string | undefined => {
  for (const key of RETIRED_COMPREHENSIVE_ORDER_AND_FUND_BACKUP_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
    if (dataScope === 'basic') return BASIC_BACKUP_WITH_BUSINESS_TABLES;
    const records = data[key];
    if (!Array.isArray(records) || records.length !== 0) return RETIRED_COMPREHENSIVE_ORDER_AND_FUND_BACKUP_REASON;
  }
  const hasRetiredSales = containsBackupRow(
    data.salesOrders,
    (row) =>
      row.comprehensiveOrderId != null ||
      row.comprehensive_order_id != null ||
      isBackupMarker(row.orderType, RETIRED_COMPREHENSIVE_ORDER_AND_FUND_SALE_TYPES) ||
      isBackupMarker(row.order_type, RETIRED_COMPREHENSIVE_ORDER_AND_FUND_SALE_TYPES),
  );
  const hasRetiredFinance = containsBackupRow(
    data.financeLogs,
    (row) =>
      isBackupMarker(row.refType, RETIRED_COMPREHENSIVE_ORDER_AND_FUND_FINANCE_REFS) ||
      isBackupMarker(row.ref_type, RETIRED_COMPREHENSIVE_ORDER_AND_FUND_FINANCE_REFS),
  );
  const hasRetiredStock = containsBackupRow(
    data.stockLogs,
    (row) =>
      isBackupMarker(row.refType, RETIRED_COMPREHENSIVE_ORDER_AND_FUND_STOCK_REFS) ||
      isBackupMarker(row.ref_type, RETIRED_COMPREHENSIVE_ORDER_AND_FUND_STOCK_REFS),
  );
  return hasRetiredSales || hasRetiredFinance || hasRetiredStock
    ? RETIRED_COMPREHENSIVE_ORDER_AND_FUND_BACKUP_REASON
    : undefined;
};

const retiredAdvanceDeliveryInputKeys = RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS.flatMap((key) => [
  key,
  key.replace(/[A-Z]/g, (letter) => '_' + letter.toLowerCase()),
]);
export const RETIRED_ADVANCE_DELIVERY_SALE_TYPES = ['advance_settlement'] as const;
export const RETIRED_ADVANCE_DELIVERY_FINANCE_REFS = ['advance_settlement_cancel'] as const;
export const RETIRED_ADVANCE_DELIVERY_STOCK_REFS = ['advance_delivery'] as const;
export const RETIRED_ADVANCE_DELIVERY_STOCK_TYPES = ['advance_delivery_out', 'advance_delivery_cancel'] as const;
const retiredAdvanceDeliveryBackupReason = '备份文件包含已退役的先送货结算数据，已拒绝处理';

export const getRetiredAdvanceDeliveryBackupReason = (
  data: Record<string, unknown>,
  dataScope: BackupDataScope,
): string | undefined => {
  for (const key of retiredAdvanceDeliveryInputKeys) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
    if (dataScope === 'basic') return '基础数据备份不能携带旧先送货结算业务表';
    const records = data[key];
    if (!Array.isArray(records) || records.length !== 0) return retiredAdvanceDeliveryBackupReason;
  }
  const hasRetiredSales = containsBackupRow(
    data.salesOrders,
    (row) =>
      isBackupMarker(row.orderType, RETIRED_ADVANCE_DELIVERY_SALE_TYPES) ||
      isBackupMarker(row.order_type, RETIRED_ADVANCE_DELIVERY_SALE_TYPES),
  );
  const hasRetiredFinance = containsBackupRow(
    data.financeLogs,
    (row) =>
      isBackupMarker(row.refType, RETIRED_ADVANCE_DELIVERY_FINANCE_REFS) ||
      isBackupMarker(row.ref_type, RETIRED_ADVANCE_DELIVERY_FINANCE_REFS),
  );
  const hasRetiredStock = containsBackupRow(
    data.stockLogs,
    (row) =>
      isBackupMarker(row.refType, RETIRED_ADVANCE_DELIVERY_STOCK_REFS) ||
      isBackupMarker(row.ref_type, RETIRED_ADVANCE_DELIVERY_STOCK_REFS) ||
      isBackupMarker(row.type, RETIRED_ADVANCE_DELIVERY_STOCK_TYPES),
  );
  return hasRetiredSales || hasRetiredFinance || hasRetiredStock
    ? retiredAdvanceDeliveryBackupReason
    : undefined;
};

export const RESTORE_TABLE_ORDER: readonly BackupDataKey[] = getBackupTables('full')
  .map(({ key }) => key)
  .filter((key) => !RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS.some((legacyKey) => legacyKey === key));

export const RETIRED_AI_CONFIG_KEY = 'ai_config';

export const isRetiredAiConfigRecord = (record: unknown): boolean => {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const { configKey, config_key: legacyKey } = record as {
    configKey?: unknown;
    config_key?: unknown;
  };
  // 仅用于识别退役键，普通配置键及值保持原样。
  return [configKey, legacyKey].some(
    (key) =>
      typeof key === 'string' &&
      key
        .normalize('NFKD')
        .replace(/[\p{M}\p{Default_Ignorable_Code_Point}]/gu, '')
        .trim()
        .toLowerCase() === RETIRED_AI_CONFIG_KEY,
  );
};

const HISTORICAL_LINKED_COST_AMOUNT_PATTERN = /^(?:0|[1-9]\d{0,17})\.\d{2}$/;

export const classifyHistoricalLinkedCostPairs = (
  salesItems: unknown,
): 'absent' | 'present' | 'invalid' => {
  if (!Array.isArray(salesItems)) return 'absent';

  let hasEvidence = false;
  for (const raw of salesItems as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    if (
      Object.prototype.hasOwnProperty.call(item, 'historical_linked_cost_amount') ||
      Object.prototype.hasOwnProperty.call(item, 'historical_linked_cost_quantity')
    ) {
      return 'invalid';
    }
    const hasAmount = Object.prototype.hasOwnProperty.call(item, 'historicalLinkedCostAmount');
    const hasQuantity = Object.prototype.hasOwnProperty.call(item, 'historicalLinkedCostQuantity');
    if (!hasAmount && !hasQuantity) continue;
    if (hasAmount !== hasQuantity) return 'invalid';

    const { historicalLinkedCostAmount: amount, historicalLinkedCostQuantity: quantity } = item;
    if (amount === null && quantity === null) continue;
    // 历史关联归集只接受确认的正采购价；真实零成本出库有独立字段。
    if (
      typeof amount !== 'string' ||
      !HISTORICAL_LINKED_COST_AMOUNT_PATTERN.test(amount) ||
      amount === '0.00' ||
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      quantity > 2147483647 ||
      item.quantity !== quantity
    ) {
      return 'invalid';
    }
    hasEvidence = true;
  }
  return hasEvidence ? 'present' : 'absent';
};

type HistoricalLinkedCostBackupRow = {
  id: number;
  orderId: number;
  orderNo: string;
  productId: number;
  quantity: number;
  amount: string;
};

type CurrentHistoricalLinkedCostRow = Pick<
  HistoricalLinkedCostBackupRow,
  'id' | 'orderId' | 'productId' | 'quantity'
> & {
  historicalLinkedCostAmount?: string | null;
  historicalLinkedCostQuantity?: number | null;
};

export const hasHistoricalLinkedCostMergeConflict = (
  incoming: readonly HistoricalLinkedCostBackupRow[],
  currentOrders: readonly Pick<HistoricalLinkedCostBackupRow, 'id' | 'orderNo'>[],
  currentItems: readonly CurrentHistoricalLinkedCostRow[],
): boolean => {
  const currentItemsById = new Map(currentItems.map((item) => [item.id, item]));
  const currentOrderNos = new Map(currentOrders.map(({ id, orderNo }) => [id, orderNo]));
  return incoming.some((row) => {
    const orderNo = currentOrderNos.get(row.orderId);
    if (orderNo !== undefined && orderNo !== row.orderNo) return true;

    const current = currentItemsById.get(row.id);
    // 同主键合并会跳过现有行，只有同一单据且证据完全相同才可跳过。
    return (
      current !== undefined &&
      (orderNo === undefined ||
        current.orderId !== row.orderId ||
        current.productId !== row.productId ||
        current.quantity !== row.quantity ||
        current.historicalLinkedCostAmount !== row.amount ||
        current.historicalLinkedCostQuantity !== row.quantity)
    );
  });
};

const isHistoricalBackupId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647;

// 非空证据必须能定位到本份备份内唯一的销售明细和销售单号。
const collectHistoricalLinkedCostBackupRows = (
  salesItems: unknown,
  salesOrders: unknown,
): HistoricalLinkedCostBackupRow[] | null => {
  if (!Array.isArray(salesItems) || !Array.isArray(salesOrders)) return null;
  const orderNos = new Map<number, string>();
  for (const raw of salesOrders as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const { id, orderNo } = raw as Record<string, unknown>;
    if (
      !isHistoricalBackupId(id) ||
      orderNos.has(id) ||
      typeof orderNo !== 'string' ||
      orderNo.trim() === ''
    ) {
      return null;
    }
    orderNos.set(id, orderNo);
  }

  const itemIds = new Set<number>();
  const rows: HistoricalLinkedCostBackupRow[] = [];
  for (const raw of salesItems as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const { id, orderId, productId, historicalLinkedCostAmount, historicalLinkedCostQuantity } =
      raw as Record<string, unknown>;
    if (!isHistoricalBackupId(id) || itemIds.has(id)) return null;
    itemIds.add(id);
    // 此处的非空金额和数量已通过精度、同明细数量及成对校验。
    if (typeof historicalLinkedCostAmount !== 'string') continue;
    if (
      !isHistoricalBackupId(orderId) ||
      !isHistoricalBackupId(productId) ||
      typeof historicalLinkedCostQuantity !== 'number'
    ) {
      return null;
    }
    const orderNo = orderNos.get(orderId);
    if (orderNo === undefined) return null;
    rows.push({
      id,
      orderId,
      orderNo,
      productId,
      quantity: historicalLinkedCostQuantity,
      amount: historicalLinkedCostAmount,
    });
  }
  return rows;
};

export const validateHistoricalLinkedCostBackupData = (
  data: Record<string, unknown>,
  dataScope: BackupDataScope,
):
  | { ok: true; historicalLinkedCosts?: HistoricalLinkedCostBackupRow[] }
  | { ok: false; reason: string } => {
  const historicalCosts = classifyHistoricalLinkedCostPairs(data.salesItems);
  if (historicalCosts === 'invalid') {
    return { ok: false, reason: '备份销售明细的历史关联成本字段不正确' };
  }
  if (historicalCosts === 'present') {
    const rows =
      dataScope === 'basic'
        ? null
        : collectHistoricalLinkedCostBackupRows(data.salesItems, data.salesOrders);
    if (!rows) return { ok: false, reason: '备份销售明细的历史关联成本归属不正确' };
    return { ok: true, historicalLinkedCosts: rows };
  }
  return { ok: true };
};

export const validateBackupDataFile = (
  payload: unknown,
):
  | {
      ok: true;
      dataScope: BackupDataScope;
      missingKeys: BackupDataKey[];
      historicalLinkedCosts?: HistoricalLinkedCostBackupRow[];
      legacySalesPurchaseLinks?: LegacySalesPurchaseCostLink[];
    }
  | { ok: false; reason: string; dataScope?: BackupDataScope; missingKeys?: BackupDataKey[] } => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, reason: '备份文件结构不正确' };
  }

  const data = payload as BackupDataFile;
  if (
    typeof data.version !== 'string' ||
    data.version.trim() === '' ||
    typeof data.createdAt !== 'string' ||
    data.createdAt.trim() === '' ||
    !data.data ||
    typeof data.data !== 'object' ||
    Array.isArray(data.data)
  ) {
    return { ok: false, reason: '备份文件结构不正确' };
  }

  const dataScope = normalizeBackupDataScope(data.dataScope);
  if (getBoundStandaloneSqliteSequelize()) {
    if (
      data.edition !== desktopBackupHeader.edition ||
      data.formatVersion !== desktopBackupHeader.formatVersion ||
      data.schemaVersion !== desktopBackupHeader.schemaVersion ||
      data.version !== BACKUP_VERSION ||
      typeof data.applicationVersion !== 'string' ||
      !applicationVersionPattern.test(data.applicationVersion) ||
      data.dataScope !== dataScope
    ) {
      return { ok: false, reason: '请选择当前 SQLite 单机版生成的备份文件' };
    }
    const created = new Date(data.createdAt);
    if (!Number.isFinite(created.getTime()) || created.toISOString() !== data.createdAt) {
      return { ok: false, reason: '单机备份创建时间格式无效', dataScope };
    }
    const permitted = new Set<string>(getBackupTables(dataScope).map(({ key }) => key));
    for (const [key, rows] of Object.entries(data.data)) {
      if (
        !permitted.has(key) ||
        !Array.isArray(rows) ||
        rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))
      ) {
        return { ok: false, reason: `单机备份数据表 ${key} 格式或范围不正确`, dataScope };
      }
    }
  }
  const retiredOrderInput = getRetiredOrderInputReason(data.data);
  if (retiredOrderInput) return { ok: false, reason: retiredOrderInput, dataScope };
  const systemConfigs = data.data.systemConfigs;
  if (Array.isArray(systemConfigs) && systemConfigs.some(isRetiredAiConfigRecord)) {
    return {
      ok: false,
      reason: '备份文件包含已退役的 AI 配置，已拒绝恢复',
      dataScope,
    };
  }
  for (const key of RETIRED_AI_BACKUP_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(data.data, key)) continue;
    if (dataScope === 'basic') {
      return { ok: false, reason: BASIC_BACKUP_WITH_BUSINESS_TABLES, dataScope };
    }
    const records = data.data[key];
    if (!Array.isArray(records) || records.length !== 0) {
      return {
        ok: false,
        reason: '备份文件包含已退役的 AI 数据或 AI 数据桶格式无效，已拒绝恢复',
        dataScope,
      };
    }
  }
  let legacySalesPurchaseLinks: LegacySalesPurchaseCostLink[] | undefined;
  for (const key of LEGACY_SALES_PURCHASE_BACKUP_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(data.data, key)) continue;
    if (dataScope === 'basic') {
      return { ok: false, reason: '基础数据备份不能携带旧采销关联或请求记录', dataScope };
    }
    const records = data.data[key];
    if (!Array.isArray(records)) {
      return { ok: false, reason: `备份文件中的旧采销数据表 ${key} 格式不正确`, dataScope };
    }
    if (key === 'salesPurchaseLinks' && records.length) {
      const parsed = parseLegacySalesPurchaseBackupLinks(records);
      if (!parsed) {
        return { ok: false, reason: '备份文件中的旧采销关联记录格式不正确', dataScope };
      }
      legacySalesPurchaseLinks = parsed;
    }
  }
  for (const key of ['approvalLogs', 'approval_logs']) {
    if (!Object.prototype.hasOwnProperty.call(data.data, key)) continue;
    if (dataScope === 'basic') {
      return { ok: false, reason: '基础数据备份不能携带旧订单审批数据', dataScope };
    }
    const records = data.data[key];
    if (!Array.isArray(records) || records.length !== 0) {
      return {
        ok: false,
        reason: '备份文件包含已退役的订单审批数据或数据桶格式无效，已拒绝恢复',
        dataScope,
      };
    }
  }
  const retiredComprehensiveOrderAndFund = getRetiredComprehensiveOrderAndFundBackupReason(data.data, dataScope);
  if (retiredComprehensiveOrderAndFund) return { ok: false, reason: retiredComprehensiveOrderAndFund, dataScope };
  const retiredAdvanceDelivery = getRetiredAdvanceDeliveryBackupReason(data.data, dataScope);
  if (retiredAdvanceDelivery) return { ok: false, reason: retiredAdvanceDelivery, dataScope };

  const financeRequests = data.data.financePaymentRequests;
  if (dataScope === 'basic' && Array.isArray(financeRequests)) {
    const forbiddenAction = (
      [PURCHASE_CREATION_MUTATION_ACTION, SALES_CREATION_MUTATION_ACTION] as const
    ).find((action) =>
      financeRequests.some(
        (record: unknown) =>
          record !== null &&
          typeof record === 'object' &&
          String(Reflect.get(record, 'action')).trim().toLowerCase() === action,
      ),
    );
    if (forbiddenAction) {
      return {
        ok: false,
        reason: `基础数据备份不能携带${creationDocumentLabel(forbiddenAction)}创建回执`,
        dataScope,
      };
    }
  }
  const legacyOptionalKeys = new Set<BackupDataKey>();
  if (['1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8'].includes(data.version)) {
    legacyOptionalKeys.add('stockAdjustmentRequests');
  }
  if (data.version === '1.2' || data.version === '1.3') {
    legacyOptionalKeys.add('financePaymentRequests');
  }
  if (['1.2', '1.3', '1.4'].includes(data.version)) {
    legacyOptionalKeys.add('stocktakes');
    legacyOptionalKeys.add('stocktakeItems');
  }
  const missingKeys = getRequiredBackupKeys(dataScope).filter(
    (key) => !legacyOptionalKeys.has(key) && !Array.isArray(data.data?.[key]),
  );

  if (missingKeys.length > 0) {
    return {
      ok: false,
      reason: `备份文件缺少必要数据表: ${missingKeys.join(', ')}`,
      dataScope,
      missingKeys,
    };
  }

  if (Object.prototype.hasOwnProperty.call(data.data, 'users')) {
    const userValidation = validateUserBackupRecords(data.data.users);
    if (!userValidation.ok) {
      return { ok: false, reason: userValidation.reason, dataScope };
    }
    if (dataScope === 'business') {
      return {
        ok: false,
        reason: '业务备份不能包含 users 身份数据，请选择正确的备份范围',
        dataScope,
      };
    }
  }

  const historicalCosts = validateHistoricalLinkedCostBackupData(data.data, dataScope);
  return historicalCosts.ok
    ? {
        ...historicalCosts,
        dataScope,
        missingKeys: [],
        ...(legacySalesPurchaseLinks && { legacySalesPurchaseLinks }),
      }
    : { ...historicalCosts, dataScope };
};

const BCRYPT_HASH_PATTERN = /^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/;

export const isBcryptHash = (value: unknown): value is string =>
  typeof value === 'string' && BCRYPT_HASH_PATTERN.test(value);

// 邮件找回已退役；兼容ORM属性名与旧SQL列名，不从历史JSON恢复这些字段。
export const RETIRED_USER_RECOVERY_FIELDS: readonly string[] = [
  'email',
  'passwordResetToken',
  'passwordResetExpires',
  'password_reset_token',
  'password_reset_expires',
];

export const validateUserBackupRecords = (
  records: unknown,
): { ok: true } | { ok: false; reason: string } => {
  if (!Array.isArray(records)) {
    return { ok: false, reason: 'users 备份数据格式不正确' };
  }

  if (records.length !== 1) {
    return { ok: false, reason: 'users 备份必须恰好包含一个固定管理员' };
  }

  const missingPasswordCount = records.filter((record) => {
    const password = (record as { password?: unknown })?.password;
    return typeof password !== 'string' || password.trim() === '';
  }).length;

  if (missingPasswordCount > 0) {
    return {
      ok: false,
      reason: `users 备份中有 ${missingPasswordCount} 条记录缺少 password 字段，已拒绝恢复`,
    };
  }

  if (records.some((record) => !isBcryptHash((record as { password?: unknown })?.password))) {
    return {
      ok: false,
      reason: 'users 备份 password 仅接受本机支持的 bcrypt 密码哈希，已拒绝恢复',
    };
  }

  const user = records[0] as Record<string, unknown>;
  if (
    !user ||
    typeof user !== 'object' ||
    Array.isArray(user) ||
    user.id !== 1 ||
    user.username !== 'admin' ||
    user.role !== 'admin' ||
    user.status !== 1
  ) {
    return { ok: false, reason: 'users 备份不符合本机管理员要求，请选择本软件生成的备份' };
  }

  if (
    RETIRED_USER_RECOVERY_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(user, field))
  ) {
    return { ok: false, reason: 'users 备份包含已退役的邮件找回字段，已拒绝恢复' };
  }

  return { ok: true };
};

type SalesPurchaseRequestBackupValidationInput = {
  salesPurchaseRequests: unknown;
  salesOrders: unknown;
  purchaseOrders: unknown;
  users: unknown;
};

const getPositiveRecordIdSet = (records: unknown): Set<number> => {
  if (!Array.isArray(records)) return new Set();
  return new Set(
    records
      .map((record) => Number((record as { id?: unknown })?.id))
      .filter((id) => Number.isSafeInteger(id) && id > 0),
  );
};

const parseIdempotencyResult = (value: unknown): Record<string, unknown> | null => {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      return null;
    }
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
};

export const validateSalesPurchaseRequestBackupRecords = ({
  salesPurchaseRequests,
  salesOrders,
  purchaseOrders,
  users,
}: SalesPurchaseRequestBackupValidationInput): { ok: true } | { ok: false; reason: string } => {
  if (
    !Array.isArray(salesPurchaseRequests) ||
    !Array.isArray(salesOrders) ||
    !Array.isArray(purchaseOrders) ||
    !Array.isArray(users)
  ) {
    return { ok: false, reason: '销售转采购幂等备份数据格式不正确' };
  }

  const salesOrderIds = getPositiveRecordIdSet(salesOrders);
  const purchaseOrderIds = getPositiveRecordIdSet(purchaseOrders);
  const userIds = getPositiveRecordIdSet(users);
  const requestScopes = new Set<string>();

  for (const rawRecord of salesPurchaseRequests) {
    if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) {
      return { ok: false, reason: '销售转采购幂等记录格式不正确' };
    }
    const record = rawRecord as Record<string, unknown>;
    const requestId = Number(record.id);
    const salesOrderId = Number(record.salesOrderId);
    const createdBy = Number(record.createdBy);
    const idempotencyKey = record.idempotencyKey;
    const requestHash = record.requestHash;

    if (
      !Number.isSafeInteger(requestId) ||
      requestId <= 0 ||
      !Number.isSafeInteger(salesOrderId) ||
      salesOrderId <= 0 ||
      !Number.isSafeInteger(createdBy) ||
      createdBy <= 0 ||
      typeof idempotencyKey !== 'string' ||
      !/^[\x20-\x7e]{1,128}$/.test(idempotencyKey) ||
      typeof requestHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(requestHash) ||
      record.status !== 'succeeded'
    ) {
      return { ok: false, reason: `销售转采购幂等记录 ${requestId || '未知'} 字段不正确` };
    }

    const requestScope = `${salesOrderId}:${createdBy}:${idempotencyKey}`;
    if (requestScopes.has(requestScope)) {
      return { ok: false, reason: `销售转采购幂等记录 ${requestId} 存在重复幂等键` };
    }
    requestScopes.add(requestScope);

    if (!salesOrderIds.has(salesOrderId)) {
      return {
        ok: false,
        reason: `销售转采购幂等记录 ${requestId} 引用的销售单 ${salesOrderId} 不存在`,
      };
    }
    if (!userIds.has(createdBy)) {
      return {
        ok: false,
        reason: `销售转采购幂等记录 ${requestId} 引用的用户 ${createdBy} 不存在`,
      };
    }

    const result = parseIdempotencyResult(record.resultJson);
    if (
      !result ||
      Number(result.salesOrderId) !== salesOrderId ||
      typeof result.salesOrderNo !== 'string' ||
      !Array.isArray(result.purchaseOrders)
    ) {
      return { ok: false, reason: `销售转采购幂等记录 ${requestId} 的历史结果格式不正确` };
    }

    for (const rawPurchaseOrder of result.purchaseOrders) {
      const purchaseOrderId = Number((rawPurchaseOrder as { id?: unknown } | null | undefined)?.id);
      if (!Number.isSafeInteger(purchaseOrderId) || purchaseOrderId <= 0) {
        return { ok: false, reason: `销售转采购幂等记录 ${requestId} 的历史结果格式不正确` };
      }
      if (!purchaseOrderIds.has(purchaseOrderId)) {
        return {
          ok: false,
          reason: `销售转采购幂等记录 ${requestId} 引用的采购单 ${purchaseOrderId} 不存在`,
        };
      }
    }
  }

  return { ok: true };
};

type FinancePaymentBackupInput = {
  financePaymentRequests: unknown;
  users: unknown;
  customers: unknown;
  suppliers: unknown;
  salesOrders: unknown;
  purchaseOrders: unknown;
  purchaseItems: unknown;
};

const isPositiveRecordId = (value: unknown): boolean =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

const creationDocumentLabel = (action: CreationMutationAction) =>
  action === PURCHASE_CREATION_MUTATION_ACTION ? '采购' : '销售';

const isCreationRequestRecord = (
  input: unknown,
  action: CreationMutationAction,
): input is Record<string, unknown> =>
  input !== null &&
  typeof input === 'object' &&
  !Array.isArray(input) &&
  Reflect.get(input, 'action') === action;

export const isPurchaseCreationRequestRecord = (input: unknown): input is Record<string, unknown> =>
  isCreationRequestRecord(input, PURCHASE_CREATION_MUTATION_ACTION);

export const isSalesCreationRequestRecord = (input: unknown): input is Record<string, unknown> =>
  isCreationRequestRecord(input, SALES_CREATION_MUTATION_ACTION);

type OrderReferences = Map<number, Record<string, unknown> | null>;

const orderReferences = (orders: unknown[]): OrderReferences => {
  const references: OrderReferences = new Map();
  for (const order of orders) {
    if (!order || typeof order !== 'object' || Array.isArray(order)) continue;
    const record = order as Record<string, unknown>;
    if (!isPositiveRecordId(record.id)) continue;
    const id = Number(record.id);
    references.set(id, references.has(id) ? null : record);
  }
  return references;
};

const invalidCreation = (
  action: CreationMutationAction,
  record: Record<string, unknown>,
  reason: string,
) =>
  ({
    ok: false,
    reason: `${creationDocumentLabel(action)}创建回执 ${Number(record.id) || '未知'} ${reason}`,
  }) as const;

const isIndependentSalesCreationOrder = (
  order: Record<string, unknown>,
  fromBackup: boolean,
): boolean =>
  // 恢复调用 SalesOrder.create。旧备份省略类型时 ORM 使用 standard，显式 null 不使用默认值。
  (order.orderType === 'standard' || (fromBackup && order.orderType === undefined)) &&
  (order.comprehensiveOrderId === null ||
    (fromBackup && order.comprehensiveOrderId === undefined)) &&
  (order.order_type === undefined || order.order_type === 'standard') &&
  order.comprehensive_order_id == null;

const validateCreationReferences = (
  action: CreationMutationAction,
  records: Record<string, unknown>[],
  orders: OrderReferences,
): { ok: true } | { ok: false; reason: string } => {
  const label = creationDocumentLabel(action);
  const orderIdentities = new Set<string>();
  for (const record of records) {
    const result = parseIdempotencyResult(record.resultJson);
    if (
      !isCreationMutationResult(result, record.amount) ||
      Number(record.targetId) !== result.orderId
    ) {
      return invalidCreation(action, record, `的结果或目标${label} ID 不正确`);
    }
    const identity = JSON.stringify([result.orderId, result.orderNo]);
    if (orderIdentities.has(identity)) {
      return invalidCreation(action, record, `存在重复的${label}身份`);
    }
    orderIdentities.add(identity);
    const order = orders.get(result.orderId);
    if (order === null) {
      return invalidCreation(action, record, `引用的${label} ID 不唯一`);
    }
    if (result.deleted) {
      // 已删除的主键在覆盖恢复后可能被不同单号复用。
      if (order?.orderNo === result.orderNo) {
        return invalidCreation(action, record, `已删除的原${label}仍然存在`);
      }
      continue;
    }
    if (order?.orderNo !== result.orderNo || Number(order.createdBy) !== Number(record.createdBy)) {
      return invalidCreation(action, record, `引用的${label}不存在或单号、创建者不匹配`);
    }
    if (
      action === SALES_CREATION_MUTATION_ACTION &&
      !isIndependentSalesCreationOrder(order, true)
    ) {
      return invalidCreation(action, record, '引用的销售单不是独立普通销售');
    }
  }
  return { ok: true };
};

export const validateFinancePaymentRequestBackupRecords = (
  input: FinancePaymentBackupInput,
  options?: { allowPurchaseCreationReceipts?: true; allowSalesCreationReceipts?: true },
): { ok: true } | { ok: false; reason: string } => {
  if (Object.values(input).some((records) => !Array.isArray(records))) {
    return { ok: false, reason: '财务收付款幂等备份数据格式不正确' };
  }
  const userIds = getPositiveRecordIdSet(input.users);
  const customerIds = getPositiveRecordIdSet(input.customers);
  const supplierIds = getPositiveRecordIdSet(input.suppliers);
  const orderMap = (records: unknown) =>
    new Map(
      (records as Record<string, unknown>[])
        .filter((record) => record && isPositiveRecordId(record.id))
        .map((record) => [Number(record.id), record]),
    );
  const salesOrders = orderMap(input.salesOrders);
  const purchaseOrders = orderMap(input.purchaseOrders);
  const purchaseItemSuppliers = new Set(
    (input.purchaseItems as Record<string, unknown>[])
      .filter(
        (item) => item && isPositiveRecordId(item.orderId) && isPositiveRecordId(item.supplierId),
      )
      .map((item) => `${Number(item.orderId)}:${Number(item.supplierId)}`),
  );
  const requestIds = new Set<number>();
  const requestScopes = new Set<string>();
  const purchaseCreationRequests: Record<string, unknown>[] = [];
  const salesCreationRequests: Record<string, unknown>[] = [];

  for (const raw of input.financePaymentRequests as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, reason: '财务收付款幂等记录格式不正确' };
    }
    const record = raw as Record<string, unknown>;
    const id = Number(record.id);
    const createdBy = Number(record.createdBy);
    const targetId = Number(record.targetId);
    const fail = (reason: string) => ({
      ok: false as const,
      reason: `财务收付款幂等记录 ${id || '未知'} ${reason}`,
    });
    if (
      !isPositiveRecordId(record.id) ||
      !isPositiveRecordId(record.createdBy) ||
      !isPositiveRecordId(record.targetId) ||
      !['receive', 'pay', ...MUTATION_REQUEST_ACTIONS].includes(String(record.action)) ||
      typeof record.idempotencyKey !== 'string' ||
      !/^[\x21-\x7e]{1,128}$/.test(record.idempotencyKey) ||
      typeof record.requestHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(record.requestHash)
    ) {
      return fail('字段不正确');
    }
    const scope = JSON.stringify([createdBy, record.action, record.idempotencyKey]);
    if (requestIds.has(id) || requestScopes.has(scope)) return fail('存在重复主键或幂等键');
    requestIds.add(id);
    requestScopes.add(scope);
    if (!userIds.has(createdBy)) return fail(`引用的用户 ${createdBy} 不存在`);
    const creationAction = String(record.action);
    if (isCreationMutationAction(creationAction)) {
      const purchase = creationAction === PURCHASE_CREATION_MUTATION_ACTION;
      const enabled = purchase
        ? options?.allowPurchaseCreationReceipts
        : options?.allowSalesCreationReceipts;
      if (!enabled) return fail(`含未启用的${creationDocumentLabel(creationAction)}创建回执`);
      if (!isCreationRequestRecord(record, creationAction)) return fail('字段不正确');
      (purchase ? purchaseCreationRequests : salesCreationRequests).push(record);
      continue;
    }
    if (MUTATION_REQUEST_ACTIONS.includes(record.action as MutationRequestAction)) {
      const action = record.action as MutationRequestAction;
      const result = parseIdempotencyResult(record.resultJson);
      if (!isValidMutationResult(action, result, record.amount))
        return fail('的退货退���历史回执不正确');
      const sales = action === 'sales_return' || action === 'customer_refund';
      const order = (sales ? salesOrders : purchaseOrders).get(result.orderId);
      if (!order || order.orderNo !== result.orderNo)
        return fail('引用的退货退款订单不存在或单号不匹配');
      if (action.endsWith('_return')) {
        if (targetId !== result.orderId) return fail('退货对象与回执订单不一致');
      } else {
        if (!(sales ? customerIds : supplierIds).has(targetId)) return fail('退款对象不存在');
        const belongsToTarget = sales
          ? Number(order.customerId) === targetId
          : Number(order.supplierId) === targetId ||
            purchaseItemSuppliers.has(`${result.orderId}:${targetId}`);
        if (!belongsToTarget) return fail('退款订单不属于退款对象');
      }
      continue;
    }
    const receive = record.action === 'receive';
    if (!(receive ? customerIds : supplierIds).has(targetId)) {
      return fail(`引用的${receive ? '客户' : '供应商'} ${targetId} 不存在`);
    }
    const result = parseIdempotencyResult(record.resultJson);
    if (
      !result ||
      !Array.isArray(result.allocatedOrders) ||
      typeof result.prepaymentAmount !== 'number'
    ) {
      return fail('的历史结果格式不正确');
    }
    try {
      const amount = new Decimal(normalizePaymentAmount(record.amount));
      const prepayment = new Decimal(result.prepaymentAmount);
      if (!prepayment.isFinite() || prepayment.lt(0) || prepayment.decimalPlaces() > 2) {
        return fail('的历史余款金额不正确');
      }
      let allocatedTotal = new Decimal(0);
      const allocatedOrderIds = new Set<number>();
      for (const rawAllocation of result.allocatedOrders) {
        if (!rawAllocation || typeof rawAllocation !== 'object' || Array.isArray(rawAllocation)) {
          return fail('的历史分配格式不正确');
        }
        const allocation = rawAllocation as Record<string, unknown>;
        const orderId = Number(allocation.orderId);
        if (
          !isPositiveRecordId(allocation.orderId) ||
          allocatedOrderIds.has(orderId) ||
          typeof allocation.orderNo !== 'string' ||
          allocation.orderNo.length === 0 ||
          typeof allocation.amount !== 'number'
        )
          return fail('的历史分配格式不正确');
        allocatedOrderIds.add(orderId);
        allocatedTotal = allocatedTotal.plus(normalizePaymentAmount(allocation.amount));
        const order = (receive ? salesOrders : purchaseOrders).get(orderId);
        if (!order) return fail(`引用的${receive ? '销售单' : '采购单'} ${orderId} 不存在`);
        if (order.orderNo !== allocation.orderNo) return fail(`引用的订单 ${orderId} 单号不匹配`);
        const belongsToTarget = receive
          ? Number(order.customerId) === targetId
          : Number(order.supplierId) === targetId ||
            purchaseItemSuppliers.has(`${orderId}:${targetId}`);
        if (!belongsToTarget) return fail(`引用的订单 ${orderId} 不属于收付款对象`);
      }
      if (!allocatedTotal.plus(prepayment).equals(amount))
        return fail('的分配金额与余款之和不等于收付款总额');
    } catch {
      return fail('的金额或历史结果不正确');
    }
  }
  if (purchaseCreationRequests.length > 0) {
    const purchase = validateCreationReferences(
      PURCHASE_CREATION_MUTATION_ACTION,
      purchaseCreationRequests,
      orderReferences(input.purchaseOrders as unknown[]),
    );
    if (!purchase.ok) return purchase;
  }
  return salesCreationRequests.length === 0
    ? { ok: true }
    : validateCreationReferences(
        SALES_CREATION_MUTATION_ACTION,
        salesCreationRequests,
        orderReferences(input.salesOrders as unknown[]),
      );
};

export const validateFinancePaymentRequestMergeRecords = (
  incoming: Record<string, unknown>[],
  existing: Record<string, unknown>[],
): { ok: true } | { ok: false; reason: string } => {
  const scope = (record: Record<string, unknown>) =>
    JSON.stringify([Number(record.createdBy), record.action, record.idempotencyKey]);
  const existingIds = new Map(existing.map((record) => [Number(record.id), record]));
  const existingScopes = new Map(existing.map((record) => [scope(record), record]));
  for (const record of incoming) {
    const byId = existingIds.get(Number(record.id));
    const byScope = existingScopes.get(scope(record));
    if (!byId && !byScope) continue;
    if (
      !byId ||
      !byScope ||
      Number(byScope.id) !== Number(record.id) ||
      scope(byId) !== scope(record) ||
      byId.requestHash !== record.requestHash ||
      Number(byId.targetId) !== Number(record.targetId) ||
      Number(byId.amount) !== Number(record.amount) ||
      !isDeepStrictEqual(
        parseIdempotencyResult(byId.resultJson),
        parseIdempotencyResult(record.resultJson),
      )
    ) {
      return { ok: false, reason: `财务收付款幂等记录 ${record.id} 与现有请求冲突，不能合并恢复` };
    }
  }
  return { ok: true };
};

type CreationRequestMergeInput = {
  incomingRequests: Record<string, unknown>[];
  currentRequests: Record<string, unknown>[];
};

const validateCreationRequestMerge = (
  action: CreationMutationAction,
  { incomingRequests, currentRequests }: CreationRequestMergeInput,
  incomingRows: unknown[],
  currentRows: unknown[],
): { ok: true } | { ok: false; reason: string } => {
  const requestMerge = validateFinancePaymentRequestMergeRecords(incomingRequests, currentRequests);
  if (!requestMerge.ok) return requestMerge;

  const label = creationDocumentLabel(action);
  const finalRequests = new Map(
    [...incomingRequests, ...currentRequests]
      .filter((record) => isCreationRequestRecord(record, action))
      .map((record) => [Number(record.id), record]),
  );
  const incomingOrders = orderReferences(incomingRows);
  const currentOrders = orderReferences(currentRows);
  for (const record of finalRequests.values()) {
    const result = parseIdempotencyResult(record.resultJson);
    if (!isCreationMutationResult(result, record.amount)) {
      return invalidCreation(action, record, '的结果格式不正确');
    }
    const incoming = incomingOrders.get(result.orderId);
    const current = currentOrders.get(result.orderId);
    if (incoming === null || current === null) {
      return invalidCreation(action, record, `引用的${label} ID 不唯一`);
    }
    if (result.deleted) {
      if (incoming?.orderNo === result.orderNo || current?.orderNo === result.orderNo) {
        return invalidCreation(action, record, `已删除的原${label}仍然存在`);
      }
    } else {
      if (
        incoming &&
        current &&
        (incoming.orderNo !== current.orderNo ||
          Number(incoming.createdBy) !== Number(current.createdBy))
      ) {
        return invalidCreation(action, record, `引用的${label} ID 在备份和目标库对应不同单据`);
      }
      if (
        action === SALES_CREATION_MUTATION_ACTION &&
        ((incoming && !isIndependentSalesCreationOrder(incoming, true)) ||
          (current && !isIndependentSalesCreationOrder(current, false)))
      ) {
        return invalidCreation(action, record, '引用的销售单不是独立普通销售');
      }
    }
  }
  return validateCreationReferences(
    action,
    [...finalRequests.values()],
    new Map([...incomingOrders, ...currentOrders]),
  );
};

/** 在锁定的目标视图中核对普通采购创建回执，保留已有记录优先的合并语义。 */
export const validatePurchaseCreationRequestMerge = (
  input: CreationRequestMergeInput & { incomingPurchases: unknown[]; currentPurchases: unknown[] },
) =>
  validateCreationRequestMerge(
    PURCHASE_CREATION_MUTATION_ACTION,
    input,
    input.incomingPurchases,
    input.currentPurchases,
  );

/** 当前销售单必须由实际目标读取显式类型，不能将缺失的投影当成旧备份。 */
export const validateSalesCreationRequestMerge = (
  input: CreationRequestMergeInput & { incomingSales: unknown[]; currentSales: unknown[] },
) =>
  validateCreationRequestMerge(
    SALES_CREATION_MUTATION_ACTION,
    input,
    input.incomingSales,
    input.currentSales,
  );
