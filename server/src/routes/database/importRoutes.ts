import { NextFunction, Request, Response, Router } from 'express';
import { Customer, Product, sequelize, Supplier } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { rollbackTransactionSafely } from '../../services/transactionService';
import {
  filterImportRecord,
  isSupportedImportType,
  validateImportRequest,
  type BackupRecord,
  type ImportExecuteError,
  type ImportModel,
  type ImportPreviewError,
  type ImportTemplate,
  type SupportedImportType,
} from './databaseRouteSupport';

export const registerDatabaseImportRoutes = (router: Router): void => {
  // ==================== 数据导入 ====================

  // 获取导入模板
  router.get(
    '/import/template/:type',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { type } = req.params;

        // 定义各类型的模板字段
        const templates: Record<string, ImportTemplate> = {
          products: {
            headers: [
              '商品编码',
              '商品名称',
              '分类ID',
              '规格',
              '单位',
              '进价',
              '售价',
              '库存预警值',
              '备注',
            ],
            example: ['P001', '示例商品', '1', '500ml', '瓶', '10.00', '15.00', '10', '这是备注'],
            fieldMap: [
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
          },
          suppliers: {
            headers: ['供应商编码', '供应商名称', '联系人', '联系电话', '地址', '备注'],
            example: ['S001', '示例供应商', '示例联系人', '', '', '这是备注'],
            fieldMap: ['code', 'name', 'contact', 'phone', 'address', 'remark'],
          },
          customers: {
            headers: ['客户编码', '客户名称', '联系人', '联系电话', '地址', '备注'],
            example: ['C001', '示例客户', '示例联系人', '', '', '这是备注'],
            fieldMap: ['code', 'name', 'contact', 'phone', 'address', 'remark'],
          },
        };

        if (!isSupportedImportType(type)) {
          return res.status(400).json({ success: false, message: '不支持的模板类型' });
        }

        res.json({
          success: true,
          data: templates[type],
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 预览导入数据
  router.post(
    '/import/preview',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { type, data } = req.body as { type: unknown; data: unknown };
        const validation = validateImportRequest(type, data);
        if (!validation.ok) {
          return res.status(400).json({ success: false, message: validation.message });
        }

        // 验证数据格式
        const errors: ImportPreviewError[] = [];
        const validData: BackupRecord[] = [];

        validation.data.forEach((row: BackupRecord, index: number) => {
          const rowErrors: string[] = [];

          // 根据类型验证必填字段
          switch (type) {
            case 'products':
              if (!row.name) rowErrors.push('商品名称不能为空');
              if (!row.unit) rowErrors.push('单位不能为空');
              break;
            case 'suppliers':
            case 'customers':
              if (!row.name) rowErrors.push('名称不能为空');
              break;
          }

          if (rowErrors.length > 0) {
            errors.push({ row: index + 1, errors: rowErrors });
          } else {
            validData.push(row);
          }
        });

        res.json({
          success: true,
          data: {
            total: validation.data.length,
            valid: validData.length,
            invalid: errors.length,
            errors,
            preview: validData.slice(0, 10),
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 执行导入
  router.post(
    '/import/execute',
    authMiddleware,
    requirePermission('database:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const {
          type,
          data,
          skipErrors = false,
        } = req.body as {
          type: unknown;
          data: unknown;
          skipErrors?: boolean;
        };
        const validation = validateImportRequest(type, data);
        if (!validation.ok) {
          return res.status(400).json({ success: false, message: validation.message });
        }

        const transaction = await sequelize.transaction();
        let success = 0;
        let failed = 0;
        const errors: ImportExecuteError[] = [];

        try {
          const modelMap: Record<SupportedImportType, ImportModel> = {
            products: Product as unknown as ImportModel,
            suppliers: Supplier as unknown as ImportModel,
            customers: Customer as unknown as ImportModel,
          };
          const Model = modelMap[validation.type];

          for (let i = 0; i < validation.data.length; i++) {
            try {
              await Model.create(filterImportRecord(validation.type, validation.data[i]), {
                transaction,
              });
              success++;
            } catch (importError) {
              failed++;
              if (!skipErrors) {
                errors.push({
                  row: i + 1,
                  error: importError instanceof Error ? importError.message : '导入失败',
                });
              }
            }
          }

          await transaction.commit();
        } catch (error) {
          await rollbackTransactionSafely(transaction);
          throw error;
        }

        res.json({
          success: true,
          message: '导入完成',
          data: { success, failed, errors },
        });
      } catch (error) {
        next(error);
      }
    },
  );
};
