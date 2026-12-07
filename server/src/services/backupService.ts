import { hasRetiredSalesPurchaseLinkTableRows } from './purchase/retiredPurchaseReferenceProbe';
import { hasRetiredAdvanceDeliveryTableRows } from './retiredAdvanceDeliveryTableProbe';
import { hasRetiredOrderApprovalRows as containsRetiredOrderApprovalRows } from './retiredOrderApprovalProbe';
import path from 'path';
import { badRequest, conflict } from '../utils/errors';
import fs from 'fs';
import { BackupLog, SystemConfig } from '../models';
import {
  assertDataLifecycleCoverage,
  BACKUP_VERSION,
  getBackupTables,
} from './dataLifecycleRegistry';
import { Op, Transaction } from 'sequelize';
import sequelize from '../config/database';
import {
  createBackupEditionMetadata,
  validateUserBackupRecords,
  validateHistoricalLinkedCostBackupData,
  LEGACY_SALES_PURCHASE_BACKUP_KEYS,
  isRetiredAiConfigRecord,
  getRetiredComprehensiveOrderAndFundBackupReason,
  getRetiredAdvanceDeliveryBackupReason,
  RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS,
  RETIRED_AI_CONFIG_KEY,
  RETIRED_USER_RECOVERY_FIELDS,
  type BackupDataKey,
  type BackupDataScope,
} from './backupRestoreConfig';
import { buildBackupFilename } from '../utils/backupFileNaming';
import { backupFileStorage, type BackupFileArtifact } from './backupFileStorage';
import { hasRetiredComprehensiveOrderAndFundTableRows } from './retiredComprehensiveOrderAndFundTableProbe';

// 备份目录
const BACKUP_DIR = path.join(process.cwd(), 'backups');

// 确保备份目录存在
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

// 格式化文件大小
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

type BackupDataBuckets = Partial<Record<BackupDataKey, unknown[]>>;

type BackupPayload = {
  version: string;
  createdAt: string;
  dataScope: BackupDataScope;
  data: BackupDataBuckets;
};

const collectBackupData = async (
  dataScope: BackupDataScope,
  transaction: Transaction,
): Promise<{
  data: BackupDataBuckets;
  hasLegacySalesPurchaseRows: boolean;
  hasRetiredAdvanceDeliveryRows: boolean;
  hasRetiredOrderApprovalRows: boolean;
}> => {
  const data: BackupDataBuckets = {};
  const hasRetiredOrderApprovalRows =
    dataScope !== 'basic' && (await containsRetiredOrderApprovalRows(transaction));
  const hasLegacySalesPurchaseRows =
    dataScope !== 'basic' && (await hasRetiredSalesPurchaseLinkTableRows(transaction));
  const hasRetiredAdvanceDeliveryRows = dataScope !== 'basic' && (await hasRetiredAdvanceDeliveryTableRows(transaction));
  const read = <T>(model: {
    findAll(options: { raw: true; transaction: Transaction }): Promise<T[]>;
  }) => model.findAll({ raw: true, transaction });
  assertDataLifecycleCoverage(Object.keys(sequelize.models));
  const legacySourceKeys = new Set<string>(LEGACY_SALES_PURCHASE_BACKUP_KEYS);
  for (const { key, model } of getBackupTables(dataScope)) {
    if (legacySourceKeys.has(key)) {
      // 已物化成本也不能替代旧预约和回执，旧表有记录时拒绝生成。
      continue;
    }
    if (RETIRED_ADVANCE_DELIVERY_BACKUP_KEYS.some((legacyKey) => legacyKey === key)) {
      // 与普通业务数据使用同一快照；发现旧结算数据时拒绝生成。
      continue;
    }
    if (key === 'systemConfigs') {
      const configs = await SystemConfig.findAll({
        raw: true,
        transaction,
        where: { configKey: { [Op.ne]: RETIRED_AI_CONFIG_KEY } },
      });
      data[key] = configs.filter((record) => !isRetiredAiConfigRecord(record));
      continue;
    }
    const records = await read(sequelize.models[model]);
    // 旧模型尚在的过渡期也不导出邮件找回字段；只移除固定字段，不改其它用户数据。
    data[key] =
      key === 'users' && Array.isArray(records)
        ? records.map((record) => {
            if (!record || typeof record !== 'object' || Array.isArray(record)) return record;
            return Object.fromEntries(
              Object.keys(record)
                .filter((field) => !RETIRED_USER_RECOVERY_FIELDS.includes(field))
                .map((field) => [field, (record as unknown as Record<string, unknown>)[field]]),
            );
          })
        : records;
  }
  return { data, hasLegacySalesPurchaseRows, hasRetiredAdvanceDeliveryRows, hasRetiredOrderApprovalRows };
};

export class BackupService {
  private static backupInProgress = false;

  /**
   * 创建备份
   * @param dataScope 备份范围 'full' | 'basic' | 'business'
   * @param format 格式 'json'
   * @param userId 创建者ID (可选，自动备份时为空)
   */
  static async createBackup(
    dataScope: BackupDataScope = 'full',
    format: 'json' | 'sql' = 'json',
    userId?: number,
  ) {
    if (
      typeof dataScope !== 'string' ||
      !['full', 'basic', 'business'].includes(dataScope) ||
      format !== 'json'
    ) {
      throw badRequest('备份范围必须为 full、basic 或 business，格式仅支持 json');
    }
    if (this.backupInProgress) {
      const error = new Error('已有备份任务正在执行，请稍后重试') as Error & { status?: number };
      error.status = 409;
      throw error;
    }
    this.backupInProgress = true;
    let backupLog: InstanceType<typeof BackupLog> | undefined;
    let artifact: BackupFileArtifact | undefined;
    let successRegistrationAttempted = false;
    try {
      const filename = buildBackupFilename({ dataScope, format });
      const filepath = path.join(BACKUP_DIR, filename);
      backupLog = await BackupLog.create({
        filename,
        filepath,
        filesize: 0,
        backupType: userId ? 'manual' : 'auto',
        dataScope,
        format,
        status: 'in_progress',
        createdBy: userId,
      });
      let hasRetiredComprehensiveOrderAndFundRows = false;
      const { data, hasLegacySalesPurchaseRows, hasRetiredAdvanceDeliveryRows, hasRetiredOrderApprovalRows } =
        await sequelize.transaction(
          {
            isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
            readOnly: true,
          },
          async (transaction) => {
            const snapshot = await collectBackupData(dataScope, transaction);
            // 同一只读快照内检查旧表是否仍有数据，旧记录不进入公开备份。
            if (dataScope !== 'basic') {
              hasRetiredComprehensiveOrderAndFundRows = await hasRetiredComprehensiveOrderAndFundTableRows(transaction);
            }
            return snapshot;
          },
        );

      if (dataScope !== 'business' && !validateUserBackupRecords(data.users).ok) {
        throw conflict(
          '本机管理员数据不符合备份恢复要求，无法创建备份',
          'LOCAL_ADMIN_BACKUP_STATE_INVALID',
        );
      }

      if (hasRetiredComprehensiveOrderAndFundRows || getRetiredComprehensiveOrderAndFundBackupReason(data, dataScope)) {
        throw conflict(
          '本机数据包含已退役的综合订单或客户机动费记录，无法创建备份',
          'LOCAL_RETIRED_D19_DATA_PRESENT',
        );
      }

      if (hasLegacySalesPurchaseRows) {
        throw conflict(
          '本机数据包含旧采销关联或请求记录，无法创建备份',
          'LOCAL_LEGACY_SALES_PURCHASE_BACKUP_STATE',
        );
      }
      if (!validateHistoricalLinkedCostBackupData(data, dataScope).ok) {
        throw conflict(
          '本机销售明细的历史关联成本不符合备份恢复要求，无法创建备份',
          'LOCAL_HISTORICAL_LINKED_COST_BACKUP_INVALID',
        );
      }

      if (hasRetiredAdvanceDeliveryRows || getRetiredAdvanceDeliveryBackupReason(data, dataScope)) {
        throw conflict(
          '本机数据包含已退役的先送货结算记录，无法创建备份',
          'LOCAL_RETIRED_D16_DATA_PRESENT',
        );
      }

      if (hasRetiredOrderApprovalRows) {
        throw conflict(
          '本机数据包含已退役的订单审批记录，无法创建备份',
          'LOCAL_RETIRED_ORDER_APPROVAL_DATA_PRESENT',
        );
      }

      const backupData: BackupPayload = {
        ...createBackupEditionMetadata(),
        version: BACKUP_VERSION,
        createdAt: new Date().toISOString(),
        dataScope,
        data,
      };

      // 校验和序列化完成后才排他创建，只通过本次artifact写入和核身份。
      const content = JSON.stringify(backupData, null, 2);
      artifact = backupFileStorage.createExclusive(BACKUP_DIR, filename);
      artifact.write(content);
      const info = artifact.finish();
      artifact.verify();

      // SQL抛错可能发生在提交后；一旦开始登记，不再主动删除可能已被success引用的文件。
      successRegistrationAttempted = true;
      await backupLog.update({
        filesize: info.size,
        status: 'success',
      });
      artifact.verify();

      return {
        id: backupLog.id,
        filename,
        filesize: formatFileSize(info.size),
        createdAt: backupLog.createdAt,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);

      if (!successRegistrationAttempted) {
        try {
          artifact?.discard();
        } catch {
          // 清理结果未知时保留原错；不能退回按候选路径删除。
        }
      }
      try {
        await backupLog?.update({
          status: 'failed',
          errorMessage,
        });
      } catch {
        // failed登记也可能已提交或未提交，不以第二次SQL错误覆盖本次首错。
      }
      throw error;
    } finally {
      this.backupInProgress = false;
    }
  }

  /**
   * 清理过期备份
   * @param retentionDays 保留天数
   */
  static async cleanOldBackups(retentionDays: number) {
    if (!retentionDays || retentionDays <= 0) return;

    const retentionDate = new Date();
    retentionDate.setDate(retentionDate.getDate() - retentionDays);

    try {
      // 查找需要清理的备份，仅自动备份且超过保留期限
      const oldBackups = await BackupLog.findAll({
        where: {
          backupType: 'auto',
          createdAt: {
            [Op.lt]: retentionDate,
          },
        },
      });

      console.log(
        `[BackupService] Found ${oldBackups.length} old backups to delete (retention: ${retentionDays} days)`,
      );

      for (const backup of oldBackups) {
        // 删除文件
        if (fs.existsSync(backup.filepath)) {
          try {
            fs.unlinkSync(backup.filepath);
          } catch (e) {
            console.error(`Failed to delete backup file: ${backup.filepath}`, e);
          }
        }
        // 删除记录
        await backup.destroy();
      }
    } catch (error) {
      console.error('[BackupService] cleanup error:', error);
    }
  }
}
