import express, { NextFunction, Request, Response, Router } from 'express';
import { Op, Transaction } from 'sequelize';
import SystemConfig from '../models/SystemConfig';
import sequelize from '../config/database';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { logAction, logger } from '../utils/logger';

const router: Router = express.Router();

type GeneralSettingValue = string | number | boolean;
type GeneralSettingType = 'string' | 'number' | 'boolean';

type SystemConfigResponseItem = {
  key: string;
  value: GeneralSettingValue;
  type: GeneralSettingType;
  description: string;
};

type ConfigUpdatePayload = {
  key: string;
  value: unknown;
  type?: 'string' | 'number' | 'boolean' | 'json';
  description?: string;
};

type GeneralSettingDefinition = {
  configKey: string;
  configValue: GeneralSettingValue;
  configType: GeneralSettingType;
  description: string;
  maxLength?: number;
  min?: number;
  max?: number;
  integer?: boolean;
  allowedValues?: readonly string[];
  pattern?: RegExp;
  required?: boolean;
  uppercase?: boolean;
};

export const GENERAL_SETTING_DEFINITIONS: readonly GeneralSettingDefinition[] = [
  {
    configKey: 'system_name',
    configValue: 'SmartJXC 智能进销存',
    configType: 'string' as const,
    description: '系统名称',
    maxLength: 100,
    required: true,
  },
  {
    configKey: 'company_name',
    configValue: '',
    configType: 'string' as const,
    description: '公司名称',
    maxLength: 200,
  },
  {
    configKey: 'company_address',
    configValue: '',
    configType: 'string' as const,
    description: '公司地址',
    maxLength: 200,
  },
  {
    configKey: 'company_phone',
    configValue: '',
    configType: 'string' as const,
    description: '公司电话',
    maxLength: 50,
  },
  {
    configKey: 'sidebar_style',
    configValue: 'dark',
    configType: 'string' as const,
    description: '侧边栏风格',
    allowedValues: ['dark', 'light', 'eyecare', 'tech', 'classic'],
  },
  {
    configKey: 'enable_stock_warning',
    configValue: true,
    configType: 'boolean' as const,
    description: '仪表盘库存预警提示',
  },
  {
    configKey: 'print_footer',
    configValue: '',
    configType: 'string' as const,
    description: '打印页脚内容',
    maxLength: 200,
  },
  {
    configKey: 'order_prefix_purchase',
    configValue: 'PO',
    configType: 'string' as const,
    description: '采购单号前缀',
    pattern: /^[A-Za-z0-9_-]{1,10}$/,
    required: true,
    uppercase: true,
  },
  {
    configKey: 'order_prefix_sales',
    configValue: 'SO',
    configType: 'string' as const,
    description: '销售单号前缀',
    pattern: /^[A-Za-z0-9_-]{1,10}$/,
    required: true,
    uppercase: true,
  },
  {
    configKey: 'order_prefix_quote',
    configValue: 'BJ',
    configType: 'string' as const,
    description: '报价单号前缀',
    pattern: /^[A-Za-z0-9_-]{1,10}$/,
    required: true,
    uppercase: true,
  },
  {
    configKey: 'quote_valid_days',
    configValue: 30,
    configType: 'number' as const,
    description: '报价单默认有效期天数',
    min: 1,
    max: 365,
    integer: true,
  },
  {
    configKey: 'code_prefix_supplier',
    configValue: 'SUP',
    configType: 'string' as const,
    description: '供应商编码前缀',
    pattern: /^[A-Za-z0-9_-]{1,10}$/,
    required: true,
    uppercase: true,
  },
  {
    configKey: 'code_prefix_customer',
    configValue: 'C',
    configType: 'string' as const,
    description: '客户编码前缀',
    pattern: /^[A-Za-z0-9_-]{1,10}$/,
    required: true,
    uppercase: true,
  },
  {
    configKey: 'code_prefix_product',
    configValue: 'SP',
    configType: 'string' as const,
    description: '商品编码前缀',
    pattern: /^[A-Za-z0-9_-]{1,10}$/,
    required: true,
    uppercase: true,
  },
  {
    configKey: 'print_paper_size',
    configValue: 'A4',
    configType: 'string',
    description: '打印纸张大小',
    allowedValues: ['A4', 'A5', 'Letter', 'B5'],
  },
  {
    configKey: 'print_margin_top',
    configValue: 10,
    configType: 'number',
    description: '打印上边距（毫米）',
    min: 0,
    max: 100,
  },
  {
    configKey: 'print_margin_bottom',
    configValue: 10,
    configType: 'number',
    description: '打印下边距（毫米）',
    min: 0,
    max: 100,
  },
  {
    configKey: 'print_margin_left',
    configValue: 8,
    configType: 'number',
    description: '打印左边距（毫米）',
    min: 0,
    max: 100,
  },
  {
    configKey: 'print_margin_right',
    configValue: 8,
    configType: 'number',
    description: '打印右边距（毫米）',
    min: 0,
    max: 100,
  },
  {
    configKey: 'print_font_size',
    configValue: 10,
    configType: 'number',
    description: '打印字体大小',
    min: 6,
    max: 72,
  },
  {
    configKey: 'print_header_align',
    configValue: 'center',
    configType: 'string',
    description: '打印页眉对齐方式',
    allowedValues: ['left', 'center'],
  },
  {
    configKey: 'print_show_company_info',
    configValue: true,
    configType: 'boolean',
    description: '打印时显示公司信息',
  },
  {
    configKey: 'print_show_remark',
    configValue: true,
    configType: 'boolean',
    description: '打印时显示备注',
  },
  {
    configKey: 'print_table_style',
    configValue: 'bordered',
    configType: 'string',
    description: '打印表格样式',
    allowedValues: ['bordered', 'simple', 'minimal'],
  },
  {
    configKey: 'print_footer_enabled_purchase',
    configValue: true,
    configType: 'boolean',
    description: '采购单显示打印页脚',
  },
  {
    configKey: 'print_footer_enabled_sales',
    configValue: true,
    configType: 'boolean',
    description: '销售单显示打印页脚',
  },
  {
    configKey: 'print_footer_enabled_quote',
    configValue: true,
    configType: 'boolean',
    description: '报价单显示打印页脚',
  },
  {
    configKey: 'print_footer_enabled_delivery',
    configValue: true,
    configType: 'boolean',
    description: '送货单显示打印页脚',
  },
];

const GENERAL_SETTING_MAX_BATCH_SIZE = 50;
const generalSettingDefinitionMap = new Map(
  GENERAL_SETTING_DEFINITIONS.map((config) => [config.configKey, config]),
);
export const GENERAL_SETTING_KEYS = Object.freeze(
  GENERAL_SETTING_DEFINITIONS.map((config) => config.configKey),
);

const RESET_SETTING_KEYS = {
  basic: ['sidebar_style'],
  params: [
    'enable_stock_warning',
    'quote_valid_days',
    'order_prefix_purchase',
    'order_prefix_sales',
    'order_prefix_quote',
    'code_prefix_supplier',
    'code_prefix_customer',
    'code_prefix_product',
  ],
  print: GENERAL_SETTING_KEYS.filter((key) => key.startsWith('print_')),
  all: GENERAL_SETTING_KEYS,
} as const;

type NormalizedConfigUpdate = {
  definition: GeneralSettingDefinition;
  value: GeneralSettingValue;
  storageValue: string;
};

const normalizeSettingValue = (
  definition: GeneralSettingDefinition,
  value: unknown,
): GeneralSettingValue => {
  if (definition.configType === 'boolean') {
    if (typeof value !== 'boolean') {
      throw new Error(`${definition.description}必须是布尔值`);
    }
    return value;
  }

  if (definition.configType === 'number') {
    const normalized =
      typeof value === 'number'
        ? value
        : typeof value === 'string' && value.trim()
          ? Number(value.trim())
          : Number.NaN;
    if (!Number.isFinite(normalized)) {
      throw new Error(`${definition.description}必须是有限数字`);
    }
    if (definition.integer && !Number.isInteger(normalized)) {
      throw new Error(`${definition.description}必须是整数`);
    }
    if (definition.min !== undefined && normalized < definition.min) {
      throw new Error(`${definition.description}不能小于 ${definition.min}`);
    }
    if (definition.max !== undefined && normalized > definition.max) {
      throw new Error(`${definition.description}不能大于 ${definition.max}`);
    }
    return normalized;
  }

  if (typeof value !== 'string') {
    throw new Error(`${definition.description}必须是字符串`);
  }
  let normalized = value.trim();
  if (definition.uppercase) {
    normalized = normalized.toUpperCase();
  }
  if (definition.required && !normalized) {
    throw new Error(`${definition.description}不能为空`);
  }
  if (definition.maxLength !== undefined && normalized.length > definition.maxLength) {
    throw new Error(`${definition.description}长度不能超过 ${definition.maxLength}`);
  }
  if (definition.allowedValues && !definition.allowedValues.includes(normalized)) {
    throw new Error(`${definition.description}取值无效`);
  }
  if (definition.pattern && !definition.pattern.test(normalized)) {
    throw new Error(`${definition.description}格式无效`);
  }
  return normalized;
};

const normalizeUpdateBatch = (payload: unknown): NormalizedConfigUpdate[] => {
  if (!Array.isArray(payload) || payload.length === 0) {
    throw new Error('无效的配置数据');
  }
  if (payload.length > GENERAL_SETTING_MAX_BATCH_SIZE) {
    throw new Error(`单次最多更新 ${GENERAL_SETTING_MAX_BATCH_SIZE} 个配置项`);
  }

  const seenKeys = new Set<string>();
  return payload.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('配置项格式无效');
    }
    const config = item as ConfigUpdatePayload;
    if (typeof config.key !== 'string') {
      throw new Error('配置键无效');
    }
    if (seenKeys.has(config.key)) {
      throw new Error(`配置键重复: ${config.key}`);
    }
    seenKeys.add(config.key);

    const definition = generalSettingDefinitionMap.get(config.key);
    if (!definition) {
      throw new Error(`不允许通过通用设置修改配置: ${config.key}`);
    }
    const value = normalizeSettingValue(definition, config.value);
    return {
      definition,
      value,
      storageValue: String(value),
    };
  });
};

const upsertGeneralSettings = async (
  configs: NormalizedConfigUpdate[],
  transaction: Transaction,
): Promise<Array<{ key: string; value: GeneralSettingValue; created: boolean }>> => {
  const results: Array<{ key: string; value: GeneralSettingValue; created: boolean }> = [];
  for (const config of configs) {
    const [, created] = await SystemConfig.upsert(
      {
        configKey: config.definition.configKey,
        configValue: config.storageValue,
        configType: config.definition.configType,
        description: config.definition.description,
      },
      { transaction },
    );
    results.push({
      key: config.definition.configKey,
      value: config.value,
      created: Boolean(created),
    });
  }
  return results;
};

// 公开的通用设置也供未登录页面使用。
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    // 获取已保存的配置
    let savedConfigs: SystemConfig[] = [];
    try {
      savedConfigs = await SystemConfig.findAll({
        where: { configKey: { [Op.in]: GENERAL_SETTING_KEYS } },
      });
    } catch (dbError: unknown) {
      logger.error('settings_database_read_failed_using_defaults', { error: dbError });
      // Continue with empty savedConfigs
    }

    // 创建配置映射
    const configMap: Record<string, SystemConfigResponseItem> = {};

    // 先填充默认值
    for (const defaultConfig of GENERAL_SETTING_DEFINITIONS) {
      configMap[defaultConfig.configKey] = {
        key: defaultConfig.configKey,
        value: defaultConfig.configValue,
        type: defaultConfig.configType,
        description: defaultConfig.description,
      };
    }

    // 用数据库中的值覆盖
    for (const config of savedConfigs) {
      const definition = generalSettingDefinitionMap.get(config.configKey);
      if (!definition) {
        continue;
      }
      try {
        configMap[config.configKey] = {
          key: config.configKey,
          value: normalizeSettingValue(definition, config.getParsedValue()),
          type: definition.configType,
          description: definition.description,
        };
      } catch (error) {
        logger.warn('settings_invalid_saved_value_using_default', {
          configKey: config.configKey,
          error,
        });
      }
    }

    res.json({
      success: true,
      data: configMap,
    });
  } catch (error: unknown) {
    next(error);
  }
});

// 获取单个配置
router.get(
  '/:key',
  authMiddleware,
  requirePermission('settings:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { key } = req.params;

      const definition = generalSettingDefinitionMap.get(key);
      if (!definition) {
        return res.status(404).json({
          success: false,
          message: '配置项不存在',
        });
      }

      const config = await SystemConfig.findOne({
        where: { configKey: key },
      });

      if (config) {
        let value: GeneralSettingValue = definition.configValue;
        try {
          value = normalizeSettingValue(definition, config.getParsedValue());
        } catch (error) {
          logger.warn('settings_invalid_saved_value_using_default', { configKey: key, error });
        }
        res.json({
          success: true,
          data: {
            key: config.configKey,
            value,
            type: definition.configType,
            description: definition.description,
          },
        });
      } else {
        // 查找默认配置
        res.json({
          success: true,
          data: {
            key: definition.configKey,
            value: definition.configValue,
            type: definition.configType,
            description: definition.description,
          },
        });
      }
    } catch (error: unknown) {
      next(error);
    }
  },
);

// 更新配置
router.put(
  '/',
  authMiddleware,
  requirePermission('settings:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      let configs: NormalizedConfigUpdate[];
      try {
        configs = normalizeUpdateBatch(req.body?.configs);
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: error instanceof Error ? error.message : '无效的配置数据',
        });
      }

      const results = await sequelize.transaction((transaction) =>
        upsertGeneralSettings(configs, transaction),
      );

      // Log settings update
      const updatedItems = results.map((r) => {
        return generalSettingDefinitionMap.get(r.key)?.description || r.key;
      });

      await logAction(
        req.user?.userId,
        req.user?.username,
        '系统设置',
        '更新配置',
        `更新系统配置: ${updatedItems.join(', ')}`,
        req.ip,
      );

      res.json({
        success: true,
        message: '配置更新成功',
        data: results,
      });
    } catch (error: unknown) {
      next(error);
    }
  },
);

// 重置为默认配置
router.post(
  '/reset',
  authMiddleware,
  requirePermission('settings:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = req.body?.scope;
      if (
        typeof scope !== 'string' ||
        !Object.prototype.hasOwnProperty.call(RESET_SETTING_KEYS, scope)
      ) {
        return res.status(400).json({ success: false, message: '请选择有效的重置范围' });
      }
      if (scope === 'all' && req.body?.confirmAll !== true) {
        return res.status(400).json({ success: false, message: '全量重置需要明确确认' });
      }
      const keys = RESET_SETTING_KEYS[scope as keyof typeof RESET_SETTING_KEYS];
      await SystemConfig.destroy({
        where: { configKey: { [Op.in]: keys } },
      });
      const defaults: Record<string, SystemConfigResponseItem> = {};
      for (const key of keys) {
        const definition = generalSettingDefinitionMap.get(key)!;
        defaults[key] = {
          key,
          value: definition.configValue,
          type: definition.configType,
          description: definition.description,
        };
      }

      // Log settings reset
      await logAction(
        req.user?.userId,
        req.user?.username,
        '系统设置',
        '重置配置',
        `恢复系统配置默认值，范围：${scope}，配置项：${keys.join(', ')}`,
        req.ip,
      );

      res.json({
        success: true,
        message: '所选配置已恢复默认值',
        data: defaults,
      });
    } catch (error: unknown) {
      next(error);
    }
  },
);

export default router;
