/**
 * 数据库管理服务
 */
import { getBlob, postMultipart, type ApiResponse, type ListResponse } from './api';
import request from '../utils/request';

export const FACTORY_RESET_CONTROLLED_ENTRY_MESSAGE = '恢复出厂设置需要受控入口';

// 数据库概览
export interface DatabaseOverview {
    statistics: {
        productCount: number;
        categoryCount: number;
        supplierCount: number;
        customerCount: number;
        purchaseCount: number;
        salesCount: number;
        stockLogCount: number;
        financeLogCount: number;
        userCount: number;
    };
    backup: {
        lastBackup: {
            filename: string;
            filesize: string;
            createdAt: string;
        } | null;
        backupCount: number;
    };
    autoBackupSettings: {
        enabled: boolean;
        frequency: string;
        time: string;
        retention: number;
    };
    databaseStatus: string;
}

// 备份记录
export interface BackupRecord {
    id: number;
    filename: string;
    filesize: string;
    filesizeBytes: number;
    backupType: 'manual' | 'auto';
    dataScope: string;
    format: string;
    createdAt: string;
}

export type DatabaseImportType = 'products' | 'suppliers' | 'customers';

export type DatabaseImportRow = Record<string, unknown>;

export interface ImportTemplatePayload {
    headers: string[];
    example: Array<string | number>;
}

export interface ImportPreviewError {
    row: number;
    errors: string[];
}

export interface ImportPreviewPayload {
    total: number;
    valid: number;
    invalid: number;
    errors: ImportPreviewError[];
    preview: DatabaseImportRow[];
}

export interface ImportExecuteError {
    row: number;
    error: string;
}

export interface ImportExecutePayload {
    success: number;
    failed: number;
    errors: ImportExecuteError[];
}

export interface BackupVerificationPayload {
    valid: boolean;
    message: string;
    info?: {
        version: string;
        createdAt: string;
        dataScope?: string;
        tables?: string[];
    };
}

export interface UploadedBackupPayload {
    id: number;
    filename: string;
    filesize: string;
    dataScope: string;
    info?: {
        version: string;
        createdAt: string;
        tables?: string[];
        recordCounts?: Record<string, number>;
    };
}

export const databaseService = {
    /** 获取数据库概览 */
    async getOverview(): Promise<ApiResponse<DatabaseOverview>> {
        return request.get('/database/overview');
    },

    /** 获取备份列表 */
    async getBackups(params?: {
        page?: number;
        pageSize?: number;
    }): Promise<ApiResponse<ListResponse<BackupRecord>>> {
        return request.get('/database/backups', { params });
    },

    /** 创建备份 */
    async createBackup(data?: {
        remark?: string;
        type?: string;
        dataScope?: string;
        format?: string;
    }): Promise<ApiResponse<BackupRecord>> {
        return request.post('/database/backup', data);
    },

    /** 下载备份 */
    async downloadBackup(id: number): Promise<Blob> {
        return getBlob(`/database/backup/${id}/download`);
    },

    /** 删除备份 */
    async deleteBackup(id: number): Promise<ApiResponse> {
        return request.delete(`/database/backup/${id}`);
    },

    /** 验证备份 */
    async verifyBackup(id: number): Promise<ApiResponse<BackupVerificationPayload>> {
        return request.get(`/database/backup/${id}/verify`);
    },

    /** 恢复备份 */
    async restoreBackup(data: {
        backupId: number;
        mode?: 'full' | 'merge';
        password: string;
    }): Promise<ApiResponse> {
        return request.post('/database/restore', data);
    },

    /** 清理/优化数据库 */
    async maintenanceDatabase(
        endpoint: string,
        data?: unknown
    ): Promise<ApiResponse> {
        return request.post(endpoint, data);
    },

    /** 更新自动备份设置 */
    async updateAutoBackupSettings(data: {
        enabled: boolean;
        schedule?: string;
        maxBackups?: number;
        frequency?: string;
        time?: string;
        retention?: number;
    }): Promise<ApiResponse> {
        return request.put('/database/settings/auto-backup', data);
    },

    /** 浏览器重置业务数据；出厂操作需要受控入口。 */
    async resetData(
        type: 'business' | 'factory',
        password?: string,
        confirmText?: string
    ): Promise<ApiResponse> {
        if (type !== 'business') {
            return { success: false, message: FACTORY_RESET_CONTROLLED_ENTRY_MESSAGE };
        }
        return request.post('/database/reset/business', {
            password,
            confirmText,
        });
    },

    /** 上传备份文件 */
    async uploadBackup(file: File): Promise<ApiResponse<UploadedBackupPayload>> {
        const formData = new FormData();
        formData.append('backupFile', file);
        return postMultipart<ApiResponse<UploadedBackupPayload>>('/database/backup/upload', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        });
    },

    /** 获取导入模板 */
    async getImportTemplate(type: DatabaseImportType): Promise<ApiResponse<ImportTemplatePayload>> {
        return request.get(`/database/import/template/${type}`);
    },

    /** 预览导入数据 */
    async importPreview(type: DatabaseImportType, data: DatabaseImportRow[]): Promise<ApiResponse<ImportPreviewPayload>> {
        return request.post('/database/import/preview', { type, data });
    },

    /** 执行导入 */
    async importExecute(
        type: DatabaseImportType,
        data: DatabaseImportRow[],
        skipErrors?: boolean
    ): Promise<ApiResponse<ImportExecutePayload>> {
        return request.post('/database/import/execute', { type, data, skipErrors });
    },
};
