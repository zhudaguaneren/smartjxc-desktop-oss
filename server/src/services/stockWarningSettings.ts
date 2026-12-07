import type { StockWarningSettings } from '../../../shared/contracts/stock-warning';
import DEFAULT_STOCK_WARNING_SETTINGS from '../../../shared/contracts/stock-warning.defaults.json';
import SystemConfig from '../models/SystemConfig';
import { badRequest } from '../utils/errors';

const CONFIG_KEY = 'stock_warning_settings';

export const parseStockWarningSettings = (value: unknown): StockWarningSettings => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw badRequest('库存预警配置格式错误');
  }
  const input = value as Record<string, unknown>;
  if (typeof input.enableWarning !== 'boolean' || typeof input.autoCreatePurchase !== 'boolean') {
    throw badRequest('库存预警开关必须为布尔值');
  }
  const { warningLevel1, warningLevel2, defaultPurchaseQty } = input;
  if (
    typeof warningLevel1 !== 'number' ||
    !Number.isFinite(warningLevel1) ||
    warningLevel1 < 50 ||
    warningLevel1 > 150 ||
    typeof warningLevel2 !== 'number' ||
    !Number.isFinite(warningLevel2) ||
    warningLevel2 < 10 ||
    warningLevel2 > 100 ||
    warningLevel2 > warningLevel1
  ) {
    throw badRequest('一级预警阈值须为 50–150，二级须为 10–100 且不大于一级');
  }
  if (
    typeof defaultPurchaseQty !== 'number' ||
    !Number.isSafeInteger(defaultPurchaseQty) ||
    defaultPurchaseQty < 1 ||
    defaultPurchaseQty > 2147483647
  ) {
    throw badRequest('默认采购数量须为 1–2147483647 的整数');
  }
  return {
    enableWarning: input.enableWarning,
    warningLevel1,
    warningLevel2,
    autoCreatePurchase: input.autoCreatePurchase,
    defaultPurchaseQty,
  };
};

export const readStockWarningSettings = async (): Promise<StockWarningSettings> => {
  const row = await SystemConfig.findOne({ where: { configKey: CONFIG_KEY } });
  if (!row) return { ...DEFAULT_STOCK_WARNING_SETTINGS };
  return parseStockWarningSettings(row.getParsedValue());
};

export const saveStockWarningSettings = async (value: unknown): Promise<StockWarningSettings> => {
  const settings = parseStockWarningSettings(value);
  // 单行 JSON 原子替换，防止两个请求混合保存不同的阈值与开关。
  await SystemConfig.upsert({
    configKey: CONFIG_KEY,
    configValue: JSON.stringify(settings),
    configType: 'json',
    description: '库存预警页阈值、开关及采购建议设置',
  });
  return settings;
};
