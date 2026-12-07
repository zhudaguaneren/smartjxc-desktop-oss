import { hasRetiredOrderApprovalRows } from '../../services/retiredOrderApprovalProbe';
import { NextFunction, Request, Response, Router } from 'express';
import fs from 'fs';
import crypto from 'node:crypto';
import { Op, QueryTypes, Transaction } from 'sequelize';
import { restoreForeignKeyConnectionOwner } from '../../config/database';
import { getBoundStandaloneSqliteSequelize } from '../../config/standaloneSqliteSequelize';
import { hasRetiredSalesPurchaseLinkTableRows } from '../../services/purchase/retiredPurchaseReferenceProbe';
import {
  sequelize,
  ApiAccessKey,
  User,
  Product,
  Customer,
  Supplier,
  PurchaseOrder,
  PurchaseItem,
  SalesItem,
  SalesOrder,
  Stocktake,
  StocktakeItem,
  FinancePaymentRequest,
  StockAdjustmentRequest,
  StockLog,
  BackupLog,
} from '../../models';
import { assertDataLifecycleCoverage, getBackupTables } from '../../services/dataLifecycleRegistry';
import {
  RESTORE_REFERENCE_BUCKETS,
  validateRestoreReferenceBuckets,
} from '../../services/restoreReferenceValidation';
import {
  authMiddleware,
  getAuthenticatedRequestExpiresAt,
  getAuthenticatedRequestPurpose,
  requirePermission,
} from '../../middleware/auth';
import { validateRestoreTargetIdentity } from '../../services/restoreTargetIdentity';
import { hasRetiredComprehensiveOrderAndFundTableRows } from '../../services/retiredComprehensiveOrderAndFundTableProbe';
import { hasRetiredAdvanceDeliveryTableRows } from '../../services/retiredAdvanceDeliveryTableProbe';
import { retiredBusinessMarker } from '../../services/retiredBusinessMarker';
import {
  closedLegacyMergePlans,
  materializeRestoredHistoricalSalesCosts,
  planLegacyHistoricalCostMerge,
  type HistoricalCostInsertedRows,
} from '../../services/restoredHistoricalSalesCost';
import { STANDALONE_RESTORE_SESSION_PURPOSE } from '../../services/standaloneRestoreSessionService';
import {
  BASIC_BACKUP_WITH_BUSINESS_TABLES,
  LEGACY_SALES_PURCHASE_BACKUP_KEYS,
  RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS,
  RETIRED_ADVANCE_DELIVERY_FINANCE_REFS,
  RETIRED_ADVANCE_DELIVERY_SALE_TYPES,
  RETIRED_ADVANCE_DELIVERY_STOCK_REFS,
  RETIRED_ADVANCE_DELIVERY_STOCK_TYPES,
  RETIRED_COMPREHENSIVE_ORDER_AND_FUND_SALE_TYPES,
  RETIRED_COMPREHENSIVE_ORDER_AND_FUND_FINANCE_REFS,
  RETIRED_COMPREHENSIVE_ORDER_AND_FUND_STOCK_REFS,
  RESTORE_TABLE_ORDER,
  validateBackupDataFile,
  validateSalesPurchaseRequestBackupRecords,
  validateFinancePaymentRequestBackupRecords,
  validateFinancePaymentRequestMergeRecords,
  hasHistoricalLinkedCostMergeConflict,
  isPurchaseCreationRequestRecord,
  isSalesCreationRequestRecord,
  validatePurchaseCreationRequestMerge,
  validateSalesCreationRequestMerge,
} from '../../services/backupRestoreConfig';
import {
  PURCHASE_CREATION_MUTATION_ACTION,
  SALES_CREATION_MUTATION_ACTION,
} from '../../services/mutationRequestRules';
import {
  validateStocktakeBackupRecords,
  validateStocktakeMergeRecords,
} from '../../services/stocktakeBackupValidation';
import { ApiError } from '../../utils/errors';
import { logActionStrict, logger } from '../../utils/logger';
import { normalizeTransactionLockIds } from '../../utils/transactionLockOrder';
import {
  validateStockAdjustmentBackupRecords,
  validateStockAdjustmentMergeRecords,
} from '../../services/stockAdjustmentBackupValidation';
import {
  resolveBackupFilePath,
  restoreRecordsForModel,
  restoreSqliteParentRecords,
  verifyAdminPassword,
  type BackupDataFile,
  type RestoreModel,
  type RestoreSummary,
} from './databaseRouteSupport';

// 共享表仍可能留有旧记录，即使专属表已退役也不得恢复或清掉一部分。
const retiredComprehensiveOrderAndFundSharedTargetProbes = [
  {
    model: 'SalesOrder',
    where: {
      [Op.or]: [
        { comprehensiveOrderId: { [Op.ne]: null } },
        retiredBusinessMarker('order_type', RETIRED_COMPREHENSIVE_ORDER_AND_FUND_SALE_TYPES),
      ],
    },
  },
  {
    model: 'FinanceLog',
    where: retiredBusinessMarker('ref_type', RETIRED_COMPREHENSIVE_ORDER_AND_FUND_FINANCE_REFS),
  },
  { model: 'StockLog', where: retiredBusinessMarker('ref_type', RETIRED_COMPREHENSIVE_ORDER_AND_FUND_STOCK_REFS) },
];

const retiredAdvanceDeliverySharedTargetProbes = [
  { model: 'SalesOrder', where: retiredBusinessMarker('order_type', RETIRED_ADVANCE_DELIVERY_SALE_TYPES) },
  { model: 'FinanceLog', where: retiredBusinessMarker('ref_type', RETIRED_ADVANCE_DELIVERY_FINANCE_REFS) },
  {
    model: 'StockLog',
    where: {
      [Op.or]: [
        retiredBusinessMarker('ref_type', RETIRED_ADVANCE_DELIVERY_STOCK_REFS),
        retiredBusinessMarker('type', RETIRED_ADVANCE_DELIVERY_STOCK_TYPES),
      ],
    },
  },
];

const mergeRestoreReferences = (incoming: unknown, existing: unknown): unknown[] => {
  const records = new Map<number, unknown>();
  // merge 模式遇到相同主键保留目标库记录，引用校验也必须使用这一最终视图。
  for (const record of [
    ...(Array.isArray(incoming) ? incoming : []),
    ...(Array.isArray(existing) ? existing : []),
  ]) {
    records.set(Number((record as { id?: unknown })?.id), record);
  }
  return [...records.values()];
};

// 仅缺省scope的已知格式可按旧full合同救援；显式未知scope不能依赖normalizer。
const legacyFullRestoreVersions: readonly string[] = [
  '1.2',
  '1.3',
  '1.4',
  '1.5',
  '1.6',
  '1.7',
  '1.8',
  '1.9',
];

const refuseRestore = (status: number, message: string, data?: { missingTables: string[] }) =>
  ({ kind: 'rejected', error: { status, message, data } }) as const;

export type RestoreOutcome =
  | Readonly<{ kind: 'completed'; value: RestoreSummary }>
  | Readonly<{ kind: 'rejected'; error: ReturnType<typeof refuseRestore>['error'] | ApiError }>;

/** 只在确定无写入、回滚或提交后返回结果。受限恢复的未知终态通过异常交付。 */
export async function restoreDatabaseWithOutcome(req: Request): Promise<RestoreOutcome> {
  const localFullRestore =
    getAuthenticatedRequestPurpose(req) === STANDALONE_RESTORE_SESSION_PURPOSE;
  let transactionRequested = false;
  try {
    const { backupId, password, mode = 'full' } = req.body;
    if (mode !== 'full' && mode !== 'merge') {
      return refuseRestore(400, '恢复模式无效');
    }
    if (localFullRestore && mode !== 'full') {
      return refuseRestore(400, '本机完整恢复仅允许完整覆盖');
    }
    assertDataLifecycleCoverage(Object.keys(sequelize.models));
    const userId = req.user?.userId;

    // 验证管理员密码
    if (!userId || !(await verifyAdminPassword(userId, password))) {
      return refuseRestore(403, '密码验证失败');
    }

    const backup = await BackupLog.findByPk(backupId);
    if (!backup) {
      return refuseRestore(404, '备份不存在');
    }

    const backupFilePath = resolveBackupFilePath(backup.filepath);
    if (!backupFilePath || !fs.existsSync(backupFilePath)) {
      return refuseRestore(404, '备份文件不存在');
    }

    const content = fs.readFileSync(backupFilePath, 'utf8');
    const backupData = JSON.parse(content) as BackupDataFile;
    const backupValidation = validateBackupDataFile(backupData);

    if (!backupValidation.ok) {
      return refuseRestore(400, backupValidation.reason, {
        missingTables: backupValidation.missingKeys || [],
      });
    }

    if (localFullRestore) {
      // 与实际恢复共用这一次读取/解析；不能在外部预检后让处理器重读另一个scope。
      const hasScope = Object.prototype.hasOwnProperty.call(backupData, 'dataScope');
      const explicitFull = hasScope && backupData.dataScope === 'full';
      const legacyFull =
        !hasScope &&
        typeof backupData.version === 'string' &&
        legacyFullRestoreVersions.includes(backupData.version);
      if (backupValidation.dataScope !== 'full' || (!explicitFull && !legacyFull)) {
        return refuseRestore(400, '本机完整恢复只接受完整备份');
      }
    }

    const financeRequests = Array.isArray(backupData.data?.financePaymentRequests)
      ? backupData.data.financePaymentRequests
      : [];
    const purchaseCreationRequests = financeRequests.filter(isPurchaseCreationRequestRecord);
    const salesCreationRequests = financeRequests.filter(isSalesCreationRequestRecord);
    const creationRequests = [...purchaseCreationRequests, ...salesCreationRequests];
    if (
      backupValidation.dataScope === 'basic' &&
      (backupData.data?.stocktakes !== undefined ||
        backupData.data?.stockAdjustmentRequests !== undefined ||
        backupData.data?.stocktakeItems !== undefined)
    ) {
      return refuseRestore(400, BASIC_BACKUP_WITH_BUSINESS_TABLES);
    }
    if (
      backupValidation.dataScope === 'basic' &&
      (backupData.data?.salesOrders !== undefined || backupData.data?.salesItems !== undefined)
    ) {
      return refuseRestore(409, '基础数据备份不能携带销售单据或明细');
    }
    if (backupValidation.dataScope !== 'basic' && backupData.data) {
      // 旧备份覆盖恢复也应清除新业务表；merge 对空桶保持现有记录。
      if (backupData.data.stocktakes === undefined) backupData.data.stocktakes = [];
      if (backupData.data.stockAdjustmentRequests === undefined)
        backupData.data.stockAdjustmentRequests = [];
      if (backupData.data.stocktakeItems === undefined) backupData.data.stocktakeItems = [];
    }

    if (backupValidation.dataScope === 'full' || backupValidation.dataScope === 'business') {
      const requestOwners =
        backupValidation.dataScope === 'full'
          ? backupData.data?.users
          : await User.findAll({ attributes: ['id'], raw: true });
      const requestValidation = validateSalesPurchaseRequestBackupRecords({
        salesPurchaseRequests:
          backupData.data == null
            ? []
            : (Reflect.get(backupData.data, 'salesPurchaseRequests') ?? []),
        salesOrders: backupData.data?.salesOrders,
        purchaseOrders: backupData.data?.purchaseOrders,
        users: requestOwners,
      });
      if (!requestValidation.ok) {
        return refuseRestore(400, requestValidation.reason);
      }
      // 历史版本没有此表；覆盖恢复时也必须清空现有请求，防止旧结果假成功。
      if (
        backupData.data &&
        (backupData.version === '1.2' || backupData.version === '1.3') &&
        backupData.data.financePaymentRequests === undefined
      ) {
        backupData.data.financePaymentRequests = [];
      }
      const paymentRequests = backupData.data?.financePaymentRequests;
      let [customers, suppliers] =
        backupValidation.dataScope === 'full'
          ? [backupData.data?.customers, backupData.data?.suppliers]
          : await Promise.all([
              Customer.findAll({ attributes: ['id'], raw: true }),
              Supplier.findAll({ attributes: ['id'], raw: true }),
            ]);
      let paymentUsers: unknown = requestOwners;
      let salesOrders: unknown = backupData.data?.salesOrders;
      let purchaseOrders: unknown = backupData.data?.purchaseOrders;
      let purchaseItems: unknown = backupData.data?.purchaseItems;
      if (mode === 'merge' && paymentRequests?.length) {
        const [
          currentUsers,
          currentCustomers,
          currentSuppliers,
          currentSales,
          currentPurchases,
          currentItems,
        ] = await Promise.all([
          User.findAll({ attributes: ['id'], raw: true }),
          Customer.findAll({ attributes: ['id'], raw: true }),
          Supplier.findAll({ attributes: ['id'], raw: true }),
          SalesOrder.findAll({
            attributes:
              salesCreationRequests.length > 0
                ? ['id', 'customerId', 'orderNo', 'createdBy', 'orderType', 'comprehensiveOrderId']
                : ['id', 'customerId', 'orderNo'],
            raw: true,
          }),
          PurchaseOrder.findAll({
            attributes:
              purchaseCreationRequests.length > 0
                ? ['id', 'supplierId', 'orderNo', 'createdBy']
                : ['id', 'supplierId', 'orderNo'],
            raw: true,
          }),
          PurchaseItem.findAll({ attributes: ['id', 'orderId', 'supplierId'], raw: true }),
        ]);
        paymentUsers = mergeRestoreReferences(requestOwners, currentUsers);
        customers = mergeRestoreReferences(customers, currentCustomers) as typeof customers;
        suppliers = mergeRestoreReferences(suppliers, currentSuppliers) as typeof suppliers;
        salesOrders = mergeRestoreReferences(salesOrders, currentSales);
        purchaseOrders = mergeRestoreReferences(purchaseOrders, currentPurchases);
        purchaseItems = mergeRestoreReferences(purchaseItems, currentItems);
      }
      const paymentValidation = validateFinancePaymentRequestBackupRecords(
        {
          financePaymentRequests: paymentRequests,
          users: paymentUsers,
          customers,
          suppliers,
          salesOrders,
          purchaseOrders,
          purchaseItems,
        },
        { allowPurchaseCreationReceipts: true, allowSalesCreationReceipts: true },
      );
      if (!paymentValidation.ok) {
        return refuseRestore(400, paymentValidation.reason);
      }
      if (mode === 'merge' && paymentRequests?.length) {
        const mergeValidation = validateFinancePaymentRequestMergeRecords(
          paymentRequests,
          (await FinancePaymentRequest.findAll({ raw: true })) as unknown as Record<
            string,
            unknown
          >[],
        );
        if (!mergeValidation.ok) {
          return refuseRestore(400, mergeValidation.reason);
        }
      }
    }

    const incomingPurchases = Array.isArray(backupData.data?.purchaseOrders)
      ? backupData.data.purchaseOrders
      : [];
    const incomingSales = Array.isArray(backupData.data?.salesOrders)
      ? backupData.data.salesOrders
      : [];
    const touchedPurchaseIds = normalizeTransactionLockIds([
      ...purchaseCreationRequests.map((record) => Number(record.targetId)),
      ...incomingPurchases.map((record) => Number(record?.id)),
    ]);
    const touchedSalesIds = normalizeTransactionLockIds([
      ...salesCreationRequests.map((record) => Number(record.targetId)),
      ...incomingSales.map((record) => Number(record?.id)),
    ]);
    const historicalLinks = backupValidation.legacySalesPurchaseLinks ?? [];
    const checkLegacyCostOverwrite = mode === 'full' && historicalLinks.length > 0;
    const checkLegacyCostMerge = mode === 'merge' && historicalLinks.length > 0;
    let legacyCostPlan: NonNullable<Awaited<ReturnType<typeof planLegacyHistoricalCostMerge>>> = [];
    let legacyCostHeads: { sales: SalesOrder[]; purchases: PurchaseOrder[] } | undefined;

    // 使用事务进行恢复
    transactionRequested = true;
    const transaction = await sequelize.transaction({
      isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
      logging: false,
    });
    const result: RestoreSummary = { restored: {}, skipped: {}, errors: {} };
    let settlementStarted = false;
    let auditFailed = false;
    const rejectAfterRollback = async (status: number, message: string) => {
      settlementStarted = true;
      await transaction.rollback();
      return refuseRestore(status, message);
    };

    try {
      if (
        backupValidation.dataScope === 'basic' &&
        (Array.isArray(backupData.data?.purchaseOrders) ||
          Array.isArray(backupData.data?.purchaseItems))
      ) {
        // 旧版允许基础备份附带采购桶；已有创建回执时不能只改采购而留下旧回执。
        const receipt = await FinancePaymentRequest.findOne({
          attributes: ['id'],
          where: { action: PURCHASE_CREATION_MUTATION_ACTION, createdBy: userId },
          raw: true,
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (receipt) {
          return await rejectAfterRollback(409, '基础数据备份不能改动已有创建回执的采购单');
        }
      }
      if (mode === 'merge' && (touchedPurchaseIds.length > 0 || touchedSalesIds.length > 0)) {
        // 先按既有次序锁采购头和销售头，再锁两种动作的回执。
        const currentPurchases =
          touchedPurchaseIds.length === 0
            ? []
            : await PurchaseOrder.findAll({
                attributes: [
                  'id',
                  'orderNo',
                  'createdBy',
                  ...(checkLegacyCostMerge ? ['status'] : []),
                ],
                where: { id: touchedPurchaseIds },
                raw: true,
                transaction,
                lock: transaction.LOCK.UPDATE,
                order: [['id', 'ASC']],
              });
        const currentSales =
          touchedSalesIds.length === 0
            ? []
            : await SalesOrder.findAll({
                attributes: [
                  'id',
                  'orderNo',
                  'createdBy',
                  'orderType',
                  'comprehensiveOrderId',
                  ...(checkLegacyCostMerge ? ['needSplitDelivery'] : []),
                ],
                where: { id: touchedSalesIds },
                raw: true,
                transaction,
                lock: transaction.LOCK.UPDATE,
                order: [['id', 'ASC']],
              });
        const currentRequests = (await FinancePaymentRequest.findAll({
          where: {
            [Op.or]: [
              ...(touchedPurchaseIds.length > 0
                ? [
                    {
                      action: PURCHASE_CREATION_MUTATION_ACTION,
                      createdBy: userId,
                      targetId: touchedPurchaseIds,
                    },
                  ]
                : []),
              ...(touchedSalesIds.length > 0
                ? [
                    {
                      action: SALES_CREATION_MUTATION_ACTION,
                      createdBy: userId,
                      targetId: touchedSalesIds,
                    },
                  ]
                : []),
              ...(creationRequests.length > 0
                ? [{ id: creationRequests.map((record) => Number(record.id)) }]
                : []),
              ...(purchaseCreationRequests.length > 0
                ? [
                    {
                      action: PURCHASE_CREATION_MUTATION_ACTION,
                      createdBy: userId,
                      idempotencyKey: purchaseCreationRequests.map((record) =>
                        String(record.idempotencyKey),
                      ),
                    },
                  ]
                : []),
              ...(salesCreationRequests.length > 0
                ? [
                    {
                      action: SALES_CREATION_MUTATION_ACTION,
                      createdBy: userId,
                      idempotencyKey: salesCreationRequests.map((record) =>
                        String(record.idempotencyKey),
                      ),
                    },
                  ]
                : []),
            ],
          },
          raw: true,
          transaction,
          lock: transaction.LOCK.UPDATE,
          order: [['id', 'ASC']],
        })) as unknown as Record<string, unknown>[];
        // 按动作隔离单据 ID。共同的回执主键仍由两种校验检查冲突。
        if (
          touchedPurchaseIds.length > 0 &&
          (purchaseCreationRequests.length > 0 ||
            currentRequests.some(isPurchaseCreationRequestRecord))
        ) {
          const merge = validatePurchaseCreationRequestMerge({
            incomingRequests: purchaseCreationRequests,
            currentRequests,
            incomingPurchases,
            currentPurchases,
          });
          if (!merge.ok) return await rejectAfterRollback(409, merge.reason);
        }
        if (
          touchedSalesIds.length > 0 &&
          (salesCreationRequests.length > 0 || currentRequests.some(isSalesCreationRequestRecord))
        ) {
          const merge = validateSalesCreationRequestMerge({
            incomingRequests: salesCreationRequests,
            currentRequests,
            incomingSales,
            currentSales,
          });
          if (!merge.ok) return await rejectAfterRollback(409, merge.reason);
        }
        const historicalCosts = backupValidation.historicalLinkedCosts;
        if (historicalCosts?.length) {
          const currentItems = await SalesItem.findAll({
            attributes: [
              'id',
              'orderId',
              'productId',
              'quantity',
              'historicalLinkedCostAmount',
              'historicalLinkedCostQuantity',
            ],
            where: { id: normalizeTransactionLockIds(historicalCosts.map(({ id }) => id)) },
            raw: true,
            transaction,
            lock: transaction.LOCK.UPDATE,
            order: [['id', 'ASC']],
          });
          if (hasHistoricalLinkedCostMergeConflict(historicalCosts, currentSales, currentItems)) {
            return await rejectAfterRollback(409, '备份销售明细的历史关联成本与目标库记录冲突');
          }
        }
        if (checkLegacyCostMerge)
          legacyCostHeads = { sales: currentSales, purchases: currentPurchases };
      }

      // 库存调整始终先锁请求，再锁商品，恢复沿用相同顺序。
      const currentAdjustmentRequests = (await StockAdjustmentRequest.findAll({
        raw: true,
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      })) as unknown as Record<string, unknown>[];
      // 与保存/确认保持单头→明细→商品的锁顺序，校验最终视图后才能清库。
      const currentStocktakes = (await Stocktake.findAll({
        raw: true,
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      })) as unknown as Record<string, unknown>[];
      const currentStocktakeItems = (await StocktakeItem.findAll({
        raw: true,
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      })) as unknown as Record<string, unknown>[];
      const currentProducts = await Product.findAll({
        attributes: ['id'],
        raw: true,
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      });
      const currentUsers = await User.findAll({
        attributes: ['id', 'username', 'role', 'status', 'authEpoch', 'password'],
        raw: true,
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      });
      const actor = req.user;
      const identity = await validateRestoreTargetIdentity({
        dataScope: backupValidation.dataScope,
        mode,
        currentUsers,
        actor,
        password,
        verifiedExpiresAt: getAuthenticatedRequestExpiresAt(req),
      });
      if (!identity.ok) {
        return await rejectAfterRollback(identity.status, identity.message);
      }
      const auditActor = localFullRestore
        ? { userId: actor!.userId, username: actor!.username }
        : undefined;
      const incomingStocktakes = backupData.data?.stocktakes || [];
      const incomingStocktakeItems = backupData.data?.stocktakeItems || [];
      let stocktakes: unknown =
        backupValidation.dataScope === 'basic' ? currentStocktakes : incomingStocktakes;
      let stocktakeItems: unknown =
        backupValidation.dataScope === 'basic' ? currentStocktakeItems : incomingStocktakeItems;
      let products: unknown =
        backupData.data?.products === undefined ? currentProducts : backupData.data.products;
      let users: unknown =
        backupData.data?.users === undefined ? currentUsers : backupData.data.users;
      if (mode === 'merge') {
        products = mergeRestoreReferences(products, currentProducts);
        users = mergeRestoreReferences(users, currentUsers);
      }
      const currentStockLogs = (await StockLog.findAll({
        raw: true,
        transaction,
        lock: transaction.LOCK.UPDATE,
        order: [['id', 'ASC']],
      })) as unknown as Record<string, unknown>[];
      const incomingStockLogs = backupData.data?.stockLogs ?? [];
      const incomingAdjustmentRequests = backupData.data?.stockAdjustmentRequests ?? [];
      const adjustmentValidation = validateStockAdjustmentBackupRecords({
        stockLogs: incomingStockLogs,
        stockAdjustmentRequests: incomingAdjustmentRequests,
        users,
      });
      if (!adjustmentValidation.ok) {
        return await rejectAfterRollback(400, adjustmentValidation.reason);
      }
      if (mode === 'merge') {
        const mergeValidation = validateStockAdjustmentMergeRecords(
          { stockLogs: incomingStockLogs, requests: incomingAdjustmentRequests },
          { stockLogs: currentStockLogs, requests: currentAdjustmentRequests },
        );
        if (!mergeValidation.ok) {
          return await rejectAfterRollback(400, mergeValidation.reason);
        }
      }
      const finalAdjustmentValidation = validateStockAdjustmentBackupRecords({
        stockLogs:
          mode === 'merge'
            ? mergeRestoreReferences(incomingStockLogs, currentStockLogs)
            : (backupData.data?.stockLogs ?? currentStockLogs),
        stockAdjustmentRequests:
          mode === 'merge'
            ? mergeRestoreReferences(incomingAdjustmentRequests, currentAdjustmentRequests)
            : (backupData.data?.stockAdjustmentRequests ?? currentAdjustmentRequests),
        users,
      });
      if (!finalAdjustmentValidation.ok) {
        return await rejectAfterRollback(400, finalAdjustmentValidation.reason);
      }
      // 先校验原始桶，不能让 merge 的主键去重掩盖备份内的重复或缺失明细。
      const incomingValidation = validateStocktakeBackupRecords({
        stocktakes: incomingStocktakes,
        stocktakeItems: incomingStocktakeItems,
        products,
        users,
      });
      if (!incomingValidation.ok) {
        return await rejectAfterRollback(400, incomingValidation.reason);
      }
      if (mode === 'merge') {
        // 同一主键下的状态或实盘结果不能被静默跳过，避免重复应用已入账差额。
        const mergeValidation = validateStocktakeMergeRecords(
          incomingStocktakes,
          incomingStocktakeItems,
          currentStocktakes,
          currentStocktakeItems,
        );
        if (!mergeValidation.ok) {
          return await rejectAfterRollback(400, mergeValidation.reason);
        }
        stocktakes = mergeRestoreReferences(stocktakes, currentStocktakes);
        stocktakeItems = mergeRestoreReferences(stocktakeItems, currentStocktakeItems);
      }
      const stocktakeValidation = validateStocktakeBackupRecords({
        stocktakes,
        stocktakeItems,
        products,
        users,
      });
      if (!stocktakeValidation.ok) {
        return await rejectAfterRollback(400, stocktakeValidation.reason);
      }

      const tableMap = Object.fromEntries(
        getBackupTables('full').map(({ key, model }) => [key, sequelize.models[model]]),
      );
      // 保持普通引用表的锁顺序。旧专属表只检查是否存在记录。
      for (const key of RESTORE_REFERENCE_BUCKETS) {
        // 旧结算目标由下方只读探针检查，不再作为普通缺桶引用加锁。
        if (RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS.some((retiredKey) => retiredKey === key)) continue;
        if (
          mode !== 'merge' &&
          backupData.data != null &&
          Reflect.get(backupData.data, key) !== undefined
        )
          continue;
        const model = tableMap[key];
        if (!model) throw new Error(`缺少恢复表定义：${key}`);
        await model.findAll({
          attributes: ['id'],
          raw: true,
          transaction,
          lock: transaction.LOCK.UPDATE,
          order: [['id', 'ASC']],
        });
      }
      const retiredComprehensiveOrderAndFundMessage = '本机数据包含已退役的综合订单或客户机动费记录，无法恢复';
      if (await hasRetiredComprehensiveOrderAndFundTableRows(transaction)) {
        return await rejectAfterRollback(409, retiredComprehensiveOrderAndFundMessage);
      }
      for (const { model, where } of retiredComprehensiveOrderAndFundSharedTargetProbes) {
        const retired = await sequelize.models[model].findAll({
          attributes: ['id'],
          where,
          limit: 1,
          raw: true,
          transaction,
        });
        if (retired.length > 0) {
          return await rejectAfterRollback(409, retiredComprehensiveOrderAndFundMessage);
        }
      }
      // 旧入口已经退役，覆盖缺桶也不得重绑或清除目标库旧数据。
      const retiredAdvanceDeliveryMessage = '本机数据包含已退役的先送货结算记录，无法恢复';
      if (await hasRetiredAdvanceDeliveryTableRows(transaction)) {
        return await rejectAfterRollback(409, retiredAdvanceDeliveryMessage);
      }
      for (const { model, where } of retiredAdvanceDeliverySharedTargetProbes) {
        const retired = await sequelize.models[model].findAll({
          attributes: ['id'],
          where,
          limit: 1,
          raw: true,
          transaction,
          logging: false,
        });
        if (retired.length > 0) return await rejectAfterRollback(409, retiredAdvanceDeliveryMessage);
      }

      if (await hasRetiredOrderApprovalRows(transaction)) {
        return await rejectAfterRollback(409, '本机仍有已退役的订单审批记录，无法恢复');
      }

      const referenceValidation = validateRestoreReferenceBuckets(backupData.data || {});
      if (!referenceValidation.ok) {
        return await rejectAfterRollback(400, referenceValidation.reason);
      }

      const sqliteOverwrite = mode === 'full' && getBoundStandaloneSqliteSequelize() === sequelize;
      const restoredSuppliers = backupData.data?.suppliers;
      if (sqliteOverwrite && restoredSuppliers) {
        const supplierIds = new Set(restoredSuppliers.map(({ id }) => Number(id)));
        for (const [key, table] of [
          ['products', 'products'],
          ['purchaseOrders', 'purchase_orders'],
          ['purchaseItems', 'purchase_items'],
          ['productSuppliers', 'product_suppliers'],
          ['supplierCategories', 'supplier_categories'],
        ] as const) {
          const incoming = backupData.data?.[key];
          const references =
            incoming ??
            (await sequelize.query<{ supplierId: number }>(
              'SELECT DISTINCT supplier_id AS supplierId FROM `' +
                table +
                '` WHERE supplier_id IS NOT NULL',
              { transaction, type: QueryTypes.SELECT, logging: false },
            ));
          if (
            references.some(
              ({ supplierId }) => supplierId != null && !supplierIds.has(Number(supplierId)),
            )
          ) {
            return await rejectAfterRollback(409, '备份缺少普通业务仍引用的供应商，无法覆盖恢复');
          }
        }
      }

      // 覆盖关联、预约和回执之前须验证 SQLite 迁移记录及退役表结构。
      if (mode === 'full' && (await hasRetiredSalesPurchaseLinkTableRows(transaction))) {
        return await rejectAfterRollback(
          409,
          '本机仍有已退役的采销关联或销售转采购请求，无法覆盖恢复',
        );
      }

      // 旧关系预检用一致性读，须等原有业务锁全部取得后再建立事务快照。
      if (legacyCostHeads && backupData.data) {
        const plan = await planLegacyHistoricalCostMerge(
          backupData.data,
          historicalLinks,
          legacyCostHeads.sales,
          legacyCostHeads.purchases,
          transaction,
        );
        if (!plan) {
          return await rejectAfterRollback(409, '备份销售明细的旧关联成本与目标库来源冲突');
        }
        legacyCostPlan = plan;
      }

      // 其余锁读和业务校验也可能等待；破坏阶段开始前再核同一请求的可信截止。
      const expiresAt = getAuthenticatedRequestExpiresAt(req);
      if (expiresAt === null || !Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
        return await rejectAfterRollback(401, '当前登录状态已失效，请重新登录');
      }

      // 禁用外键检查
      await restoreForeignKeyConnectionOwner.disable(transaction);

      // JSON 备份不恢复 API 凭证；关闭外键检查时必须显式清理，防止用户 ID 复用继承旧凭证。
      await ApiAccessKey.destroy({ where: {}, transaction });

      if (mode === 'full' && backupValidation.dataScope !== 'basic') {
        // 在替换商品和用户之前，先清除引用它们的盘点明细及单头。
        await StocktakeItem.destroy({ where: {}, transaction });
        await Stocktake.destroy({ where: {}, transaction });
      }

      // 恢复各表数据
      const inserted: HistoricalCostInsertedRows = legacyCostPlan.length
        ? {
            salesOrders: new Set(),
            salesItems: new Set(),
            purchaseOrders: new Set(),
            purchaseItems: new Set(),
          }
        : {};

      const legacySourceKeys = new Set<string>(LEGACY_SALES_PURCHASE_BACKUP_KEYS);
      for (const key of RESTORE_TABLE_ORDER) {
        if (legacySourceKeys.has(key)) continue;
        const Model = tableMap[key];
        if (!Model || !backupData.data?.[key]) continue;

        const rawRecords = backupData.data[key];
        if (!Array.isArray(rawRecords)) {
          throw new Error(`${key} 数据格式不正确`);
        }
        const records =
          key === 'financePaymentRequests' || key === 'stockAdjustmentRequests'
            ? rawRecords.map((record) => ({
                ...record,
                resultJson:
                  typeof record.resultJson === 'string'
                    ? JSON.parse(record.resultJson)
                    : record.resultJson,
              }))
            : rawRecords;

        const costRows = inserted[key as keyof HistoricalCostInsertedRows];
        if (sqliteOverwrite && (key === 'suppliers' || key === 'users')) {
          const restored = await restoreSqliteParentRecords(key, Model, records, transaction);
          result.restored[key] = restored.restored;
          result.skipped[key] = restored.skipped;
          continue;
        }
        const restoreResult = await restoreRecordsForModel({
          key,
          model: Model as RestoreModel,
          records,
          mode,
          transaction,
          onInserted: costRows
            ? (record, created) => {
                const id = Number(record.id);
                if (Number((created as { id?: unknown } | null)?.id) !== id) {
                  throw new Error('合并销售明细的历史关联成本落地身份已变化');
                }
                costRows.add(id);
              }
            : undefined,
        });
        result.restored[key] = restoreResult.restored;
        result.skipped[key] = restoreResult.skipped;
      }

      if (checkLegacyCostOverwrite) {
        await materializeRestoredHistoricalSalesCosts(incomingSales, historicalLinks, transaction);
      }
      if (legacyCostPlan.length) {
        const closed = closedLegacyMergePlans(legacyCostPlan, inserted);
        if (closed.size) {
          await materializeRestoredHistoricalSalesCosts(
            incomingSales,
            historicalLinks,
            transaction,
            closed,
          );
        }
      }

      // 恢复成功后统一废止恢复前及备份中携带的所有会话。
      await User.update(
        { authEpoch: crypto.randomUUID() },
        { where: {}, transaction, hooks: false },
      );

      // 重新启用外键检查
      await restoreForeignKeyConnectionOwner.enable(transaction);

      if (auditActor) {
        // 完整覆盖可能已替换原账户，保留操作前快照而不关联新用户行。
        try {
          await logActionStrict(
            transaction,
            null,
            auditActor.username,
            '系统设置',
            '恢复完整备份',
            JSON.stringify({ dataScope: 'full', mode: 'full', actorUserId: auditActor.userId }),
            req.ip,
            String(backup.id),
          );
        } catch (error) {
          auditFailed = true;
          throw error;
        }
      }
      settlementStarted = true;
      await transaction.commit();
    } catch (error) {
      // Sequelize 的 finished 只用于避免重复 SQL，不能作为确认提交或回滚的证据。
      if (localFullRestore && settlementStarted) throw error;
      if (!(transaction as typeof transaction & { finished?: string }).finished) {
        try {
          await restoreForeignKeyConnectionOwner.enable(transaction);
        } catch (e) {
          logger.error(
            'restore_foreign_key_checks_reenable_failed',
            localFullRestore ? {} : { error: e },
          );
        }
        try {
          await transaction.rollback();
        } catch (rollbackError) {
          if (localFullRestore) throw rollbackError;
          logger.error('database_restore_rollback_failed', { error: rollbackError });
          throw error;
        }
        if (localFullRestore) {
          if (auditFailed) {
            return {
              kind: 'rejected',
              error: new ApiError(
                500,
                '本机完整恢复审计失败',
                'LOCAL_FULL_RESTORE_AUDIT_FAILED',
                true,
                false,
              ),
            };
          }
          return {
            kind: 'rejected',
            error: new ApiError(
              409,
              '完整恢复未完成，原数据已保留',
              'LOCAL_FULL_RESTORE_ROLLED_BACK',
            ),
          };
        }
      }
      throw error;
    }
    return { kind: 'completed', value: result };
  } catch (error) {
    if (!localFullRestore) throw error;
    // 申请事务前只有读取和校验。申请后若准备失败，连接的清理终态仍可能不明。
    if (!transactionRequested) {
      return {
        kind: 'rejected',
        error: new ApiError(
          409,
          '完整恢复准备失败，未写入数据',
          'LOCAL_FULL_RESTORE_PREPARATION_FAILED',
        ),
      };
    }
    // 不将可能含 SQL 或参数的原始异常交给应用日志或通用错误处理。
    throw new ApiError(
      500,
      '本机完整恢复结果未确认',
      'LOCAL_FULL_RESTORE_OUTCOME_UNKNOWN',
      true,
      false,
    );
  }
}

/** 在恢复工作结算后交付原回执；ApiError 由原错误中间件映射。 */
export function sendDatabaseRestoreOutcome(outcome: RestoreOutcome, res: Response): void {
  if (outcome.kind === 'completed') {
    res.json({ success: true, message: '数据恢复成功', data: outcome.value });
    return;
  }
  const { error } = outcome;
  if (error instanceof ApiError) throw error;
  res.status(error.status).json({
    success: false,
    message: error.message,
    ...(error.data === undefined ? {} : { data: error.data }),
  });
}

/** 与原普通恢复路由共用的末处理器；认证与权限仍由注册链负责。 */
export const databaseRestoreHandler = async (req: Request, res: Response, next: NextFunction) => {
  try {
    sendDatabaseRestoreOutcome(await restoreDatabaseWithOutcome(req), res);
  } catch (error) {
    logger.error('database_restore_failed', { error });
    next(error);
  }
};

export const registerDatabaseRestoreRoutes = (router: Router): void => {
  // ==================== 数据恢复 =============
  // 从备份恢复
  router.post(
    '/restore',
    authMiddleware,
    requirePermission('database:manage'),
    databaseRestoreHandler,
  );
};
