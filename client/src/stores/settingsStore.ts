import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
    fetchSystemConfigs,
    type SystemConfigItem,
    type SystemConfigMap,
    type SystemConfigValue,
} from '../services/settings';
import { DEFAULT_QUOTE_VALID_DAYS } from './settingsDefaults';
import { clientLogger } from '../utils/logger';

/** 打印设置类型 */
export interface PrintSettings {
    paperSize: 'A4' | 'A5' | 'Letter' | 'B5';
    marginTop: number;
    marginBottom: number;
    marginLeft: number;
    marginRight: number;
    fontSize: number;
    headerAlign: 'left' | 'center';
    showCompanyInfo: boolean;
    showRemark: boolean;
    tableStyle: 'bordered' | 'simple' | 'minimal';
    printFooterEnabled: {
        purchase: boolean;
        sales: boolean;
        quote: boolean;
        delivery: boolean;
    };
}

interface SettingsState {
    systemName: string;
    companyName: string;
    companyAddress: string;
    companyPhone: string;
    printFooter: string;
    sidebarStyle: 'dark' | 'light' | 'eyecare' | 'tech' | 'classic';
    enableStockWarning: boolean;
    quoteValidDays: number;
    printSettings: PrintSettings;
    loading: boolean;
    fetchSettings: () => Promise<void>;
    setSystemName: (name: string) => void;
    setSidebarStyle: (style: 'dark' | 'light' | 'eyecare' | 'tech' | 'classic') => void;
}

/** 默认打印设置 */
const DEFAULT_PRINT_SETTINGS: PrintSettings = {
    paperSize: 'A4',
    marginTop: 10,
    marginBottom: 10,
    marginLeft: 8,
    marginRight: 8,
    fontSize: 10,
    headerAlign: 'center',
    showCompanyInfo: true,
    showRemark: true,
    tableStyle: 'bordered',
    printFooterEnabled: {
        purchase: true,
        sales: true,
        quote: true,
        delivery: true,
    },
};

const DEFAULT_SYSTEM_NAME = '进销存系统';
const PRINT_PAPER_SIZES = ['A4', 'A5', 'Letter', 'B5'] as const;
const PRINT_HEADER_ALIGNS = ['left', 'center'] as const;
const PRINT_TABLE_STYLES = ['bordered', 'simple', 'minimal'] as const;
const SIDEBAR_STYLES = ['dark', 'light', 'eyecare', 'tech', 'classic'] as const;

const getEnumConfig = <TValue extends string>(
    settingsData: SystemConfigMap,
    key: string,
    allowedValues: readonly TValue[],
): TValue | undefined => {
    const value = getStringConfig(settingsData, key);
    return value && allowedValues.includes(value as TValue) ? (value as TValue) : undefined;
};

const isSystemConfigItem = (value: unknown): value is SystemConfigItem => {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    return (
        'key' in value &&
        typeof value.key === 'string' &&
        'type' in value &&
        typeof value.type === 'string' &&
        'description' in value &&
        typeof value.description === 'string'
    );
};

const isSystemConfigMap = (value: unknown): value is SystemConfigMap => {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    return Object.values(value).every((item) => isSystemConfigItem(item));
};

const getStringConfig = (
    settingsData: SystemConfigMap,
    key: string,
): string | undefined => {
    const value = settingsData[key]?.value;
    return typeof value === 'string' ? value : undefined;
};

const getNumberConfig = (
    settingsData: SystemConfigMap,
    key: string,
): number | undefined => {
    const value = settingsData[key]?.value;
    if (typeof value === 'number') {
        return value;
    }

    if (typeof value === 'string' && value.trim()) {
        const parsed = Number(value);
        return Number.isNaN(parsed) ? undefined : parsed;
    }

    return undefined;
};

const getNumberConfigOrDefault = (settingsData: SystemConfigMap, key: string, fallback: number): number => {
    const value = getNumberConfig(settingsData, key);
    return value !== undefined && Number.isFinite(value) ? value : fallback;
};

const getBooleanConfig = (
    settingsData: SystemConfigMap,
    key: string,
): boolean | undefined => {
    const value: SystemConfigValue | undefined = settingsData[key]?.value;

    if (typeof value === 'boolean') {
        return value;
    }

    if (typeof value === 'string') {
        if (value === 'true') {
            return true;
        }

        if (value === 'false') {
            return false;
        }
    }

    return undefined;
};

export const useSettingsStore = create<SettingsState>()(
    persist(
        (set) => ({
            systemName: DEFAULT_SYSTEM_NAME,
            companyName: '',
            companyAddress: '',
            companyPhone: '',
            printFooter: '',
            sidebarStyle: 'dark',
            enableStockWarning: true,
            quoteValidDays: DEFAULT_QUOTE_VALID_DAYS,
            printSettings: { ...DEFAULT_PRINT_SETTINGS },
            loading: false,

            fetchSettings: async () => {
                set({ loading: true });
                try {
                    const res = await fetchSystemConfigs();
                    if (res.success && isSystemConfigMap(res.data)) {
                        const settingsData = res.data;

                        // 构建打印设置
                        const printSettings: PrintSettings = {
                            paperSize: getEnumConfig(settingsData, 'print_paper_size', PRINT_PAPER_SIZES)
                                || DEFAULT_PRINT_SETTINGS.paperSize,
                            marginTop: getNumberConfigOrDefault(settingsData, 'print_margin_top', DEFAULT_PRINT_SETTINGS.marginTop),
                            marginBottom: getNumberConfigOrDefault(settingsData, 'print_margin_bottom', DEFAULT_PRINT_SETTINGS.marginBottom),
                            marginLeft: getNumberConfigOrDefault(settingsData, 'print_margin_left', DEFAULT_PRINT_SETTINGS.marginLeft),
                            marginRight: getNumberConfigOrDefault(settingsData, 'print_margin_right', DEFAULT_PRINT_SETTINGS.marginRight),
                            fontSize: getNumberConfig(settingsData, 'print_font_size') || DEFAULT_PRINT_SETTINGS.fontSize,
                            headerAlign: getEnumConfig(settingsData, 'print_header_align', PRINT_HEADER_ALIGNS)
                                || DEFAULT_PRINT_SETTINGS.headerAlign,
                            showCompanyInfo: getBooleanConfig(settingsData, 'print_show_company_info') ?? DEFAULT_PRINT_SETTINGS.showCompanyInfo,
                            showRemark: getBooleanConfig(settingsData, 'print_show_remark') ?? DEFAULT_PRINT_SETTINGS.showRemark,
                            tableStyle: getEnumConfig(settingsData, 'print_table_style', PRINT_TABLE_STYLES)
                                || DEFAULT_PRINT_SETTINGS.tableStyle,
                            printFooterEnabled: {
                                purchase: getBooleanConfig(settingsData, 'print_footer_enabled_purchase') ?? DEFAULT_PRINT_SETTINGS.printFooterEnabled.purchase,
                                sales: getBooleanConfig(settingsData, 'print_footer_enabled_sales') ?? DEFAULT_PRINT_SETTINGS.printFooterEnabled.sales,
                                quote: getBooleanConfig(settingsData, 'print_footer_enabled_quote') ?? DEFAULT_PRINT_SETTINGS.printFooterEnabled.quote,
                                delivery: getBooleanConfig(settingsData, 'print_footer_enabled_delivery') ?? DEFAULT_PRINT_SETTINGS.printFooterEnabled.delivery,
                            },
                        };

                        set({
                            systemName: getStringConfig(settingsData, 'system_name') || DEFAULT_SYSTEM_NAME,
                            companyName: getStringConfig(settingsData, 'company_name') || '',
                            companyAddress: getStringConfig(settingsData, 'company_address') || '',
                            companyPhone: getStringConfig(settingsData, 'company_phone') || '',
                            printFooter: getStringConfig(settingsData, 'print_footer') || '',
                            sidebarStyle: getEnumConfig(settingsData, 'sidebar_style', SIDEBAR_STYLES) || 'dark',
                            enableStockWarning: getBooleanConfig(settingsData, 'enable_stock_warning') ?? true,
                            quoteValidDays: getNumberConfig(settingsData, 'quote_valid_days') ?? DEFAULT_QUOTE_VALID_DAYS,
                            printSettings,
                        });
                    }
                } catch (error) {
                    clientLogger.error('获取系统设置失败:', error);
                    // 使用动态导入避免循环依赖
                    import('antd').then(({ message }) => {
                        message.warning('系统设置加载失败，部分功能可能受影响');
                    });
                } finally {
                    set({ loading: false });
                }
            },

            setSystemName: (name: string) => {
                set({ systemName: name || DEFAULT_SYSTEM_NAME });
            },
            setSidebarStyle: (style: 'dark' | 'light' | 'eyecare' | 'tech' | 'classic') => {
                set({ sidebarStyle: style });
            },
        }),
        {
            name: 'settings-storage',
            partialize: (state) => ({
                systemName: state.systemName,
                companyName: state.companyName,
                companyAddress: state.companyAddress,
                companyPhone: state.companyPhone,
                printFooter: state.printFooter,
                sidebarStyle: state.sidebarStyle,
                enableStockWarning: state.enableStockWarning,
                quoteValidDays: state.quoteValidDays,
            }),
        }
    )
);
