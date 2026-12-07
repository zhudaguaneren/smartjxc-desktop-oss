import { Request } from 'express';
import { Op, type Model, type ModelStatic, type Transaction } from 'sequelize';
import bcrypt from 'bcryptjs';
import path from 'path';
import fs from 'fs';
import crypto from 'node:crypto';
import multer, { type FileFilterCallback } from 'multer';
import { createBackupUploadStorage, type BackupUploadWorkOwner } from './backupUploadStorage';
import { User } from '../../models';
import {
  type BackupDataKey,
  isBcryptHash,
  validateUserBackupRecords,
} from '../../services/backupRestoreConfig';

export type BackupDataFile = {
  version?: unknown;
  createdAt?: unknown;
  dataScope?: unknown;
  data?: Partial<Record<BackupDataKey, BackupRecord[]>>;
};

export type BackupRecord = Record<string, unknown>;

export type RestoreSummary = {
  restored: Record<string, number>;
  skipped: Record<string, number>;
  errors: Record<string, string>;
};

export type RestoreMode = 'full' | 'merge';

export type RestoreModel = {
  destroy(options: { where: Record<string, never>; transaction: Transaction }): Promise<number>;
  findByPk(id: unknown, options: { transaction: Transaction }): Promise<unknown>;
  create(
    values: BackupRecord,
    options: {
      transaction: Transaction;
      hooks?: boolean;
      silent?: boolean;
    },
  ): Promise<unknown>;
};

export type ImportModel = Pick<RestoreModel, 'create'>;

export type AutoBackupSettings = {
  enabled: boolean;
  frequency: string;
  time: string;
  retention: number;
};

export type ImportTemplate = {
  headers: string[];
  example: string[];
  fieldMap: string[];
};

const SUPPORTED_IMPORT_TYPES = ['products', 'suppliers', 'customers'] as const;
export type SupportedImportType = (typeof SUPPORTED_IMPORT_TYPES)[number];

export const isSupportedImportType = (type: unknown): type is SupportedImportType =>
  typeof type === 'string' && SUPPORTED_IMPORT_TYPES.includes(type as SupportedImportType);

const IMPORT_ALLOWED_FIELDS: Record<SupportedImportType, readonly string[]> = {
  products: [
    'code',
    'name',
    'categoryId',
    'spec',
    'unit',
    'costPrice',
    'salePrice',
    'minStock',
    'remark',
  ],
  suppliers: ['code', 'name', 'contact', 'phone', 'address', 'remark', 'paymentTerms'],
  customers: ['code', 'name', 'shortName', 'contact', 'phone', 'address', 'remark', 'creditPeriod'],
};

export const filterImportRecord = (
  type: SupportedImportType,
  record: BackupRecord,
): BackupRecord => {
  const allowedFields = new Set(IMPORT_ALLOWED_FIELDS[type]);
  return Object.fromEntries(
    Object.entries(record).filter(([key, value]) => allowedFields.has(key) && value !== undefined),
  );
};

export const validateImportRequest = (
  type: unknown,
  data: unknown,
):
  | { ok: true; type: SupportedImportType; data: BackupRecord[] }
  | { ok: false; message: string } => {
  if (!isSupportedImportType(type)) {
    return { ok: false, message: '不支持的导入类型' };
  }

  if (!Array.isArray(data)) {
    return { ok: false, message: '导入数据必须是数组' };
  }

  return { ok: true, type, data };
};

export type ImportPreviewError = {
  row: number;
  errors: string[];
};

export type ImportExecuteError = {
  row: number;
  error: string;
};

export const restoreRecordsForModel = async ({
  key,
  model,
  records,
  mode,
  transaction,
  onInserted,
}: {
  key: string;
  model: RestoreModel;
  records: BackupRecord[];
  mode: RestoreMode;
  transaction: Transaction;
  onInserted?: (record: BackupRecord, created: unknown) => void;
}): Promise<{ restored: number; skipped: number }> => {
  if (key === 'users') {
    const validation = validateUserBackupRecords(records);
    if (!validation.ok) {
      throw new Error(validation.reason);
    }
  }

  if (mode === 'full') {
    await model.destroy({ where: {}, transaction });
  }

  let restored = 0;
  let skipped = 0;

  for (const record of records) {
    if (mode === 'merge') {
      const exists = await model.findByPk((record as { id?: unknown }).id, {
        transaction,
      });
      if (exists) {
        skipped++;
        continue;
      }
    }

    const createOptions: { transaction: Transaction; hooks?: boolean; silent?: boolean } = {
      transaction,
    };
    // 备份带修改时间时保留原值；缺日期的旧记录仍由ORM生成默认时间。
    if (record.updatedAt !== undefined && record.updatedAt !== null) createOptions.silent = true;
    if (key === 'users') {
      const password = (record as { password?: unknown }).password;
      createOptions.hooks = !isBcryptHash(password);
    }

    try {
      const restoreRecord =
        key === 'users' ? { ...record, authEpoch: crypto.randomUUID() } : record;
      const created = await model.create(restoreRecord, createOptions);
      onInserted?.(record, created);
      restored++;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`${key} 恢复失败: ${errorMessage}`);
    }
  }

  return { restored, skipped };
};

/** SQLite 的外键动作不会随检查暂缓，覆盖时保留已存在的父键身份。 */
export async function restoreSqliteParentRecords(
  key: 'suppliers' | 'users',
  model: ModelStatic<Model>,
  records: BackupRecord[],
  transaction: Transaction,
): Promise<{ restored: number; skipped: number }> {
  if (key === 'users') {
    const validation = validateUserBackupRecords(records);
    if (!validation.ok) throw new Error(validation.reason);
  }
  const ids = records.map(({ id }) => Number(id));
  if (
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) ||
    new Set(ids).size !== ids.length
  ) {
    throw new Error(`${key} 恢复记录的 ID 无效或重复`);
  }

  const attributes = model.getAttributes();
  await model.destroy({ where: { id: { [Op.notIn]: ids } }, transaction });
  for (const [index, record] of records.entries()) {
    const id = ids[index];
    const replacement = { ...record, id };
    if (key === 'users') {
      const password = String(record.password);
      Object.assign(replacement, {
        authEpoch: crypto.randomUUID(),
        password: isBcryptHash(password) ? password : await bcrypt.hash(password, 10),
      });
    }
    const silent = record.updatedAt !== undefined && record.updatedAt !== null;
    const existing = await model.findByPk(id, { transaction });
    if (existing) {
      const values = model.build(replacement).get({ plain: true }) as BackupRecord;
      for (const [name, attribute] of Object.entries(attributes)) {
        if (attribute.allowNull !== false && values[name] === undefined) values[name] = null;
      }
      delete values.id;
      const [updated] = await model.update(values, {
        where: { id },
        transaction,
        hooks: false,
        silent,
      });
      if (updated !== 1) throw new Error(`${key} 的恢复记录身份发生变化`);
    } else {
      await model.create(replacement, { transaction, hooks: false, silent });
    }
  }
  return { restored: records.length, skipped: 0 };
}

// 备份目录
export const BACKUP_DIR = path.join(process.cwd(), 'backups');

// 确保备份目录存在
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

export const resolveBackupFilePath = (
  candidatePath: string | null | undefined,
  backupDir = BACKUP_DIR,
): string | null => {
  if (!candidatePath || typeof candidatePath !== 'string') {
    return null;
  }

  const resolvedBackupDir = path.resolve(backupDir);
  const resolvedCandidatePath = path.resolve(candidatePath);
  const relativePath = path.relative(resolvedBackupDir, resolvedCandidatePath);

  if (
    relativePath === '' ||
    relativePath.startsWith('..') ||
    path.isAbsolute(relativePath) ||
    relativePath.includes(`..${path.sep}`)
  ) {
    return null;
  }

  return resolvedCandidatePath;
};

export const buildUploadedBackupFilename = (originalName: string, now = new Date()): string => {
  const rawBaseName = originalName.split(/[\\/]/).pop() || 'backup.json';
  const decodedName = rawBaseName.includes('Ã')
    ? Buffer.from(rawBaseName, 'latin1').toString('utf8')
    : rawBaseName;
  const safeName = decodedName.replace(/[^\p{L}\p{N}._-]/gu, '_');
  const timestamp = now.toISOString().replace(/[:-]/g, '').replace('T', '_').slice(0, 15);
  const extension = path.extname(safeName);
  let readableName = '';
  for (const character of safeName.slice(0, safeName.length - extension.length)) {
    if (Buffer.byteLength(readableName + character) > 160) break;
    readableName += character;
  }
  return `uploaded_${timestamp}_${crypto.randomUUID()}_${readableName}${extension}`;
};

// 配置 multer 用于备份文件上传
export const createBackupUpload = (owner?: BackupUploadWorkOwner) =>
  multer({
    storage: createBackupUploadStorage(BACKUP_DIR, buildUploadedBackupFilename, owner),
    fileFilter: (_req: Request, file: Express.Multer.File, cb: FileFilterCallback) => {
      const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      cb(null, path.extname(originalName).toLowerCase() === '.json');
    },
    limits: { fileSize: 100 * 1024 * 1024 },
  });

export const backupUpload = createBackupUpload();

// 格式化文件大小
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

// 验证管理员密码
export const verifyAdminPassword = async (userId: number, password: string): Promise<boolean> => {
  const user = await User.findByPk(userId);
  if (!user || user.role !== 'admin') return false;
  return user.validatePassword(password);
};
