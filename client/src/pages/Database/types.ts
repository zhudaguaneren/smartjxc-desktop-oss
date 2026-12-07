import type { Dayjs } from "dayjs";

export interface BackupItem {
  id: number;
  filename: string;
  filesize: string;
  filesizeBytes: number;
  backupType: "manual" | "auto";
  dataScope: string;
  format: string;
  createdAt: string;
}

export interface Overview {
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

export type ImportDataType = "products" | "suppliers" | "customers";
export type BackupTypeFilter = "all" | BackupItem["backupType"];

export interface ImportPreviewError {
  row: number;
  errors: string[];
}

export interface BackupFormValues {
  dataScope: string;
  format: string;
}

export interface RestoreFormValues {
  mode: "full" | "merge";
  password: string;
}

export interface ResetFormValues {
  type: "business" | "factory";
  password: string;
  confirmText?: string;
}

export interface AutoBackupSettingsFormValues {
  enabled: boolean;
  frequency: string;
  time: Dayjs | null;
  retention: number;
}
