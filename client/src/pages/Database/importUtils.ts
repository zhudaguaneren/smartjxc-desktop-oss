import type {
  BackupItem,
  BackupTypeFilter,
  ImportDataType,
  ImportPreviewError,
} from "./types";

const IMPORT_FIELD_MAPS: Record<ImportDataType, Record<string, string>> = {
  products: {
    商品编码: "code",
    商品名称: "name",
    分类ID: "categoryId",
    规格: "spec",
    单位: "unit",
    进价: "costPrice",
    售价: "salePrice",
    库存预警值: "minStock",
    备注: "remark",
  },
  suppliers: {
    供应商编码: "code",
    供应商名称: "name",
    联系人: "contact",
    联系电话: "phone",
    地址: "address",
    备注: "remark",
  },
  customers: {
    客户编码: "code",
    客户名称: "name",
    联系人: "contact",
    联系电话: "phone",
    地址: "address",
    备注: "remark",
  },
};

const DATA_SCOPE_LABELS: Record<string, string> = {
  full: "完整备份",
  basic: "基础数据",
  business: "业务数据",
};

const IMPORT_TYPE_LABELS: Record<ImportDataType, string> = {
  products: "商品",
  suppliers: "供应商",
  customers: "客户",
};

export const getImportTypeLabel = (type: ImportDataType) =>
  IMPORT_TYPE_LABELS[type];

export const getDataScopeLabel = (scope: string) =>
  DATA_SCOPE_LABELS[scope] || scope;

export const mapImportRows = (
  type: ImportDataType,
  rows: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> => {
  const fieldMap = IMPORT_FIELD_MAPS[type];

  return rows.map((row) => {
    const mapped: Record<string, unknown> = {};
    for (const [sourceKey, targetKey] of Object.entries(fieldMap)) {
      if (row[sourceKey] !== undefined && row[sourceKey] !== "") {
        mapped[targetKey] = row[sourceKey];
      }
    }
    return mapped;
  });
};

export const filterBackupItems = (
  items: BackupItem[],
  searchKeyword: string,
  filterType: BackupTypeFilter,
): BackupItem[] => {
  const normalizedKeyword = searchKeyword.trim().toLowerCase();

  return items.filter((item) => {
    const matchKeyword =
      !normalizedKeyword ||
      item.filename.toLowerCase().includes(normalizedKeyword);
    const matchType = filterType === "all" || item.backupType === filterType;
    return matchKeyword && matchType;
  });
};

export const buildImportPreviewErrorText = (
  errors: ImportPreviewError[],
): string =>
  errors
    .slice(0, 5)
    .map((item) => `第${item.row}行: ${item.errors.join(", ")}`)
    .join("\n");

export const filterValidImportRows = <T>(
  rows: T[],
  errors: ImportPreviewError[],
): T[] => {
  const invalidRowNumbers = new Set(errors.map((item) => item.row));

  return rows.filter((_row, index) => !invalidRowNumbers.has(index + 1));
};
