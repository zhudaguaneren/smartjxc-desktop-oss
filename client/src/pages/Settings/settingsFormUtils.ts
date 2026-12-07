import type { SystemConfigValue } from '../../services/settings';

type SettingsValues = Record<string, SystemConfigValue>;
type PaperSize = 'A4' | 'A5' | 'B5' | 'Letter';

export const buildSettingsPreview = (
  values: Record<string, unknown>,
  fallback: { paperSize: PaperSize; fontSize: number } = { paperSize: 'A4', fontSize: 10 },
) => ({
  paperSize: (values.print_paper_size as PaperSize) || fallback.paperSize,
  fontSize: (values.print_font_size as number) || fallback.fontSize,
  showCompanyInfo: values.print_show_company_info !== false,
  showRemark: values.print_show_remark !== false,
  showFooter: values.print_footer_enabled_sales !== false,
  footerText: (values.print_footer as string) || '',
  companyName: (values.company_name as string) || '',
  companyPhone: (values.company_phone as string) || '',
  companyAddress: (values.company_address as string) || '',
});

export const PRINT_PRESETS = [
  { key: 'standard', label: '应用标准样式', description: 'A4 · 标准字号 · 公司信息与备注', values: { print_paper_size: 'A4', print_font_size: 10, print_show_company_info: true, print_show_remark: true } },
  { key: 'compact', label: '应用精简样式', description: 'A5 · 小字号 · 隐藏公司信息与备注', values: { print_paper_size: 'A5', print_font_size: 9, print_show_company_info: false, print_show_remark: false } },
  { key: 'detailed', label: '应用大字样式', description: 'A4 · 大字号 · 公司信息与备注', values: { print_paper_size: 'A4', print_font_size: 11, print_show_company_info: true, print_show_remark: true } },
] as const;

export const hasSettingsChanges = (values: SettingsValues, baseline: SettingsValues) =>
  Object.keys(baseline).some(key => values[key] !== baseline[key]);

// 只更新服务端已重置的字段，保留其他模块的草稿及其待保存状态。
export const mergeSettingsReset = (values: SettingsValues, baseline: SettingsValues, defaults: SettingsValues) => {
  const nextValues = { ...values, ...defaults };
  const nextBaseline = { ...baseline, ...defaults };
  return { values: nextValues, baseline: nextBaseline, hasChanges: hasSettingsChanges(nextValues, nextBaseline) };
};
