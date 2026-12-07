import type { ImportDataType } from './types';

type RowValue = unknown;
type WorksheetRow = Record<string, RowValue>;
type FieldMap = Record<string, string>;

const EXCEL_ACCEPT = '.xlsx';

const IMPORT_FIELD_MAPS: Record<ImportDataType, FieldMap> = {
  products: {
    商品编码: 'code',
    商品名称: 'name',
    分类ID: 'categoryId',
    规格: 'spec',
    单位: 'unit',
    进价: 'costPrice',
    售价: 'salePrice',
    库存预警值: 'minStock',
    备注: 'remark',
  },
  suppliers: {
    供应商编码: 'code',
    供应商名称: 'name',
    联系人: 'contact',
    联系电话: 'phone',
    地址: 'address',
    备注: 'remark',
  },
  customers: {
    客户编码: 'code',
    客户名称: 'name',
    联系人: 'contact',
    联系电话: 'phone',
    地址: 'address',
    备注: 'remark',
  },
};

export function getDatabaseImportAccept(): string {
  return EXCEL_ACCEPT;
}

export function isSupportedDatabaseImportFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith('.xlsx');
}

export function mapImportRows(rows: WorksheetRow[], fieldMap: FieldMap): Record<string, RowValue>[] {
  return rows.map((row) => {
    const mapped: Record<string, RowValue> = {};
    for (const [cnKey, enKey] of Object.entries(fieldMap)) {
      if (row[cnKey] !== undefined && row[cnKey] !== '') {
        mapped[enKey] = row[cnKey];
      }
    }
    return mapped;
  });
}

export function mapImportRowsByType(
  type: ImportDataType,
  rows: WorksheetRow[],
): Record<string, RowValue>[] {
  return mapImportRows(rows, IMPORT_FIELD_MAPS[type]);
}

export async function downloadImportTemplate(
  headers: string[],
  example: RowValue[],
  filename: string,
): Promise<void> {
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('导入模板');

  worksheet.addRow(headers);
  worksheet.addRow(example);

  worksheet.columns = headers.map((header, index) => {
    const exampleValue = example[index] == null ? '' : String(example[index]);
    const width = Math.min(Math.max(header.length, exampleValue.length, 10) + 2, 28);
    return { header, key: `col_${index}`, width };
  });

  worksheet.getRow(1).font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function parseImportWorkbook(file: File): Promise<WorksheetRow[]> {
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const buffer = await file.arrayBuffer();
  await workbook.xlsx.load(buffer);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return [];
  }

  const headerRow = worksheet.getRow(1);
  const headerValues = Array.isArray(headerRow.values) ? headerRow.values.slice(1) : [];
  const headers = headerValues.map((cell: unknown) => (cell == null ? '' : String(cell).trim()));

  const rows: WorksheetRow[] = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }

    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    const record: WorksheetRow = {};
    headers.forEach((header, index) => {
      if (!header) {
        return;
      }
      const value = values[index];
      record[header] = value == null ? undefined : value;
    });

    const hasValue = Object.values(record).some((value) => value !== undefined && value !== '');
    if (hasValue) {
      rows.push(record);
    }
  });

  return rows;
}
