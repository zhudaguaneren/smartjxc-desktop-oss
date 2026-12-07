import Decimal from 'decimal.js';
import type { StockProductRecord } from '../services/stocks';

export const STOCK_WORKBOOK_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 返回真实 XLSX；按需加载现有依赖，避免影响日常库存查询。 */
export async function createStockWorkbook(products: StockProductRecord[]): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('库存明细');
  sheet.columns = [
    { header: '商品编码', key: 'code', width: 22 },
    { header: '商品名称', key: 'name', width: 30 },
    { header: '分类', key: 'category', width: 20 },
    { header: '规格', key: 'spec', width: 20 },
    { header: '单位', key: 'unit', width: 10 },
    { header: '当前库存', key: 'stockQty', width: 16 },
    { header: '预警库存', key: 'minStock', width: 16 },
    { header: '库存状态', key: 'stockStatus', width: 14 },
    { header: '成本单价', key: 'costPrice', width: 16 },
    { header: '库存金额', key: 'stockValue', width: 18 },
  ];
  for (const product of products) {
    const stockQty = Number(product.stockQty);
    const minStock = Number(product.minStock);
    const costPrice = Number(product.costPrice);
    if (![stockQty, minStock, costPrice].every(Number.isFinite)) throw new Error('库存数据包含无效数值，无法导出');
    sheet.addRow({
      code: product.code, name: product.name, category: product.category?.name || '未分类',
      spec: product.spec || '', unit: product.unit || '', stockQty, minStock, costPrice,
      stockStatus: stockQty === 0 ? '缺货' : stockQty <= minStock ? '预警' : '正常',
      stockValue: new Decimal(product.costPrice).mul(stockQty).toDecimalPlaces(2).toNumber(),
    });
  }
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = 'A1:J1';
  sheet.getColumn('stockQty').numFmt = '0.########';
  sheet.getColumn('minStock').numFmt = '0.########';
  sheet.getColumn('costPrice').numFmt = '0.00########';
  sheet.getColumn('stockValue').numFmt = '0.00';
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: STOCK_WORKBOOK_MIME });
}
