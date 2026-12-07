import { NextFunction, Request, Response, Router, type RequestHandler } from 'express';
import fs from 'fs';
import { body } from 'express-validator';
import { validateRequest } from '../../middleware/validate';
import { BackupLog } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { BackupService } from '../../services/backupService';
import { validateBackupDataFile } from '../../services/backupRestoreConfig';
import { logger } from '../../utils/logger';
import { downloadOwnedFile } from '../../services/ownedFileSender';
import type { SendStreamWorkOwner } from '../../services/sendStreamWorkOwner';
import { removeOwnedBackupUpload } from './backupUploadStorage';
import {
  backupUpload,
  createBackupUpload,
  formatFileSize,
  resolveBackupFilePath,
  type BackupDataFile,
} from './databaseRouteSupport';

type GetBackupUploadWorkOwner = (req: Request) => SendStreamWorkOwner;

function createBackupUploadHandler(
  ownerForRequest: GetBackupUploadWorkOwner | undefined,
  beginScopedUpload: ((req: Request) => () => void) | undefined,
): RequestHandler {
  if (ownerForRequest === undefined) return backupUpload.single('backupFile');
  const upload = createBackupUpload((req) => ownerForRequest(req)('operation')).single(
    'backupFile',
  );
  return function (this: unknown, ...input: Parameters<RequestHandler>) {
    const [req, , next] = input;
    const finish =
      beginScopedUpload === undefined ? ownerForRequest(req)('operation') : beginScopedUpload(req);
    if (typeof finish !== 'function') throw new Error('上传回调未取得工作租约');
    let completionScheduled = false;
    input[2] = function (this: unknown, ...values: unknown[]) {
      try {
        return Reflect.apply(next, this, values);
      } finally {
        if (!completionScheduled) {
          completionScheduled = true;
          // Multer先安排清理，再交付next。保留其清理及原异常的事件机会。
          setImmediate(finish);
        }
      }
    };
    // 同步异常继续沿原Express异常链。未收到实际回调时保留租约，由总截止收口。
    return Reflect.apply(upload, this, input);
  };
}

// 仅由可信服务端调用者注入。返回的owner和租约须遵守文件发送的同步合同。
export type BackupDownloadWorkOwnerSelector = (req: Request) => SendStreamWorkOwner | undefined;

// 在实际Multer启动前选择一次；回调、存储和末处理器都必须继续使用这一归属。
export type BackupUploadWorkOwnerSelector = (req: Request) => SendStreamWorkOwner | undefined;

export const registerDatabaseBackupRoutes = (
  router: Router,
  backupWorkOwner?: SendStreamWorkOwner,
  selectDownloadWorkOwner: BackupDownloadWorkOwnerSelector | undefined = undefined,
  selectUploadWorkOwner: BackupUploadWorkOwnerSelector | undefined = undefined,
): void => {
  // ==================== 数据备份 ====================

  // 创建备份
  router.post(
    '/backup',
    authMiddleware,
    requirePermission('database:manage'),
    [
      body('dataScope').optional().isString().bail().isIn(['full', 'basic', 'business']),
      body('format').optional().isString().bail().equals('json'),
    ],
    validateRequest,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { dataScope = 'full', format = 'json' } = req.body;
        const userId = req.user?.userId;

        const result = await BackupService.createBackup(dataScope, format, userId);

        res.json({
          success: true,
          message: '备份创建成功',
          data: result,
        });
      } catch (error) {
        logger.error('backup_create_failed', { error });
        next(error);
      }
    },
  );

  // 获取备份列表
  router.get(
    '/backups',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page = 1, pageSize = 20 } = req.query;
        const offset = (Number(page) - 1) * Number(pageSize);

        const { count, rows } = await BackupLog.findAndCountAll({
          where: { status: 'success' },
          order: [['createdAt', 'DESC']],
          limit: Number(pageSize),
          offset,
        });

        res.json({
          success: true,
          data: {
            list: rows.map((row) => ({
              id: row.id,
              filename: row.filename,
              filesize: formatFileSize(row.filesize),
              filesizeBytes: row.filesize,
              backupType: row.backupType,
              dataScope: row.dataScope,
              format: row.format,
              createdAt: row.createdAt,
            })),
            total: count,
            page: Number(page),
            pageSize: Number(pageSize),
          },
        });
      } catch (error) {
        logger.error('backup_list_failed', { error });
        next(error);
      }
    },
  );

  // 下载备份文件
  router.get(
    '/backup/:id/download',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      // 先登记查询，随后把工作交接给发送完成桥及真实读流。
      let downloadWorkOwner = backupWorkOwner;
      let finish: (() => void) | undefined;
      if (selectDownloadWorkOwner === undefined) {
        finish = downloadWorkOwner?.('operation');
      } else {
        try {
          downloadWorkOwner = selectDownloadWorkOwner(req);
          if (typeof downloadWorkOwner !== 'function')
            throw new TypeError('未确认备份下载工作归属');
          finish = downloadWorkOwner('operation');
          if (typeof finish !== 'function') throw new TypeError('备份下载未取得工作租约');
        } catch (error) {
          const failure =
            error instanceof Error
              ? error
              : Object.assign(new Error('备份下载工作归属选择失败'), { cause: error });
          next(failure);
          return;
        }
      }
      try {
        const { id } = req.params;
        const backup = await BackupLog.findByPk(id);

        if (!backup) {
          return res.status(404).json({ success: false, message: '备份不存在' });
        }

        const backupFilePath = resolveBackupFilePath(backup.filepath);
        if (!backupFilePath || !fs.existsSync(backupFilePath)) {
          return res.status(404).json({ success: false, message: '备份文件不存在' });
        }

        if (downloadWorkOwner === undefined) res.download(backupFilePath, backup.filename);
        else downloadOwnedFile(res, downloadWorkOwner, backupFilePath, backup.filename);
      } catch (error) {
        logger.error('backup_download_failed', { error });
        next(error);
      } finally {
        // 保留原async处理器异常的未处理拒绝事件机会，再结算调用租约。
        if (finish) setImmediate(finish);
      }
    },
  );

  // 删除备份
  router.delete(
    '/backup/:id',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const backup = await BackupLog.findByPk(id);

        if (!backup) {
          return res.status(404).json({ success: false, message: '备份不存在' });
        }

        const backupFilePath = resolveBackupFilePath(backup.filepath);
        // 删除文件
        if (backupFilePath && fs.existsSync(backupFilePath)) {
          fs.unlinkSync(backupFilePath);
        }

        // 删除记录
        await backup.destroy();

        res.json({ success: true, message: '备份删除成功' });
      } catch (error) {
        logger.error('backup_delete_failed', { error });
        next(error);
      }
    },
  );

  // 验证备份文件完整性
  router.get(
    '/backup/:id/verify',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const backup = await BackupLog.findByPk(id);

        if (!backup) {
          return res.status(404).json({ success: false, message: '备份不存在' });
        }

        const backupFilePath = resolveBackupFilePath(backup.filepath);
        if (!backupFilePath || !fs.existsSync(backupFilePath)) {
          return res.json({
            success: true,
            data: { valid: false, message: '备份文件不存在' },
          });
        }

        try {
          const content = fs.readFileSync(backupFilePath, 'utf8');
          const data = JSON.parse(content) as BackupDataFile;
          const validation = validateBackupDataFile(data);

          if (!validation.ok) {
            return res.json({
              success: true,
              data: {
                valid: false,
                message: validation.reason,
                missingTables: validation.missingKeys || [],
              },
            });
          }

          res.json({
            success: true,
            data: {
              valid: true,
              message: '备份文件完整',
              info: {
                version: data.version,
                createdAt: data.createdAt,
                dataScope: validation.dataScope,
                tables: Object.keys(data.data || {}),
              },
            },
          });
        } catch {
          res.json({
            success: true,
            data: { valid: false, message: '备份文件损坏或格式错误' },
          });
        }
      } catch (error) {
        logger.error('backup_validate_failed', { error });
        next(error);
      }
    },
  );

  let uploadOwnerForRequest: GetBackupUploadWorkOwner | undefined =
    backupWorkOwner === undefined ? undefined : () => backupWorkOwner;
  let beginScopedUpload: ((req: Request) => () => void) | undefined;
  if (selectUploadWorkOwner !== undefined) {
    const requestOwners = new WeakMap<Request, SendStreamWorkOwner>();
    uploadOwnerForRequest = (req) => {
      const owner = requestOwners.get(req);
      if (owner === undefined) throw new Error('未绑定备份上传工作归属');
      return owner;
    };
    beginScopedUpload = (req) => {
      try {
        if (requestOwners.has(req)) throw new Error('重复绑定备份上传工作归属');
        const owner = selectUploadWorkOwner(req);
        if (typeof owner !== 'function') throw new TypeError('未确认备份上传工作归属');
        const finish = owner('operation');
        if (typeof finish !== 'function') throw new TypeError('上传回调未取得工作租约');
        // 原存储和迟到的清理共用req。响应完成或断开均不能先撤销归属。
        requestOwners.set(req, owner);
        return finish;
      } catch (error) {
        if (error instanceof Error) throw error;
        throw Object.assign(new Error('备份上传工作归属选择失败'), { cause: error });
      }
    };
  }

  // 上传备份文件并预览
  router.post(
    '/backup/upload',
    authMiddleware,
    requirePermission('database:manage'),
    createBackupUploadHandler(uploadOwnerForRequest, beginScopedUpload),
    async (req: Request, res: Response, next: NextFunction) => {
      const finish = uploadOwnerForRequest?.(req)('operation');
      let recorded = false;
      try {
        if (!req.file) {
          return res.status(400).json({ success: false, message: '请选择备份文件' });
        }

        const filepath = req.file.path;
        const filename = req.file.filename;

        // 读取并验证备份文件
        const content = fs.readFileSync(filepath, 'utf8');
        let backupData;
        try {
          backupData = JSON.parse(content);
        } catch {
          // 删除无效文件
          await removeOwnedBackupUpload(req.file);
          return res
            .status(400)
            .json({ success: false, message: '备份文件格式无效，请上传有效的JSON格式备份文件' });
        }

        const backupValidation = validateBackupDataFile(backupData);

        if (!backupValidation.ok) {
          await removeOwnedBackupUpload(req.file);
          return res.status(400).json({
            success: false,
            message: backupValidation.reason,
            data: { missingTables: backupValidation.missingKeys || [] },
          });
        }

        // 创建备份记录
        const stats = fs.statSync(filepath);
        const userId = req.user?.userId;

        const backupLog = await BackupLog.create({
          filename,
          filepath,
          filesize: stats.size,
          backupType: 'manual',
          dataScope: backupValidation.dataScope,
          format: 'json',
          status: 'success',
          createdBy: userId,
        });
        recorded = true;

        res.json({
          success: true,
          message: '备份文件上传成功',
          data: {
            id: backupLog.id,
            filename,
            filesize: formatFileSize(stats.size),
            dataScope: backupValidation.dataScope,
            info: {
              version: backupData.version,
              createdAt: backupData.createdAt,
              tables: Object.keys(backupData.data || {}),
              recordCounts: Object.fromEntries(
                Object.entries(backupData.data || {}).map(([key, value]) => [
                  key,
                  Array.isArray(value) ? value.length : 0,
                ]),
              ),
            },
          },
        });
      } catch (error) {
        if (req.file && !recorded) {
          try {
            await removeOwnedBackupUpload(req.file);
          } catch (cleanupError) {
            logger.error('backup_upload_cleanup_failed', { error: cleanupError });
          }
        }
        logger.error('backup_upload_failed', { error });
        next(error);
      } finally {
        // 仍由原末处理器等待记录和清理，不以发送响应或断线授予完成权。
        if (finish) setImmediate(finish);
      }
    },
  );
};
