import React from 'react';
import type { PropsWithChildren } from 'react';
import { ConfigProvider } from 'antd';
import type { ThemeConfig } from 'antd';
import { useUserPreferenceStore } from '../../stores/userPreferenceStore';

/** 后台页面与其弹窗共享主题；继承外层字号、密度及动画偏好。 */
export const managementTheme: ThemeConfig = {
  token: {
    colorPrimary: '#164b91', colorPrimaryHover: '#286ac0', colorPrimaryActive: '#123d76',
    colorSuccess: '#3f7958', colorWarning: '#916b21', colorError: '#b54242', colorInfo: '#285b98',
    colorText: '#263448', colorTextSecondary: '#65748a', colorBorderSecondary: '#e3e8f0',
    colorBgContainer: '#ffffff', colorBgLayout: '#f5f7fb',
    borderRadius: 8, borderRadiusLG: 12, borderRadiusSM: 6,
  },
  components: {
    Card: { borderRadiusLG: 12 },
    Table: { borderRadius: 9, borderRadiusLG: 9, headerBg: '#f7f9fc', headerColor: '#65748a', rowHoverBg: '#f3f7fd' },
    Button: {
      borderRadius: 8, fontWeight: 500,
      primaryShadow: '0 2px 4px rgb(22 75 145 / 12%)', dangerShadow: 'none',
      defaultShadow: '0 1px 2px rgb(31 59 96 / 3%)',
      defaultBorderColor: '#dce4ee', defaultColor: '#34465e',
      defaultHoverBg: '#f2f7fd', defaultHoverBorderColor: '#94b6df',
      defaultActiveBg: '#e8f1fc', defaultActiveBorderColor: '#164b91',
    },
    Input: { borderRadius: 7 }, Select: { borderRadius: 7 },
  },
};

const highContrastTheme: ThemeConfig = {
  ...managementTheme,
  token: { ...managementTheme.token, colorText: '#111111', colorTextSecondary: '#333333', colorBorder: '#737373', colorBorderSecondary: '#737373' },
  components: { ...managementTheme.components, Table: { ...managementTheme.components?.Table, headerColor: '#333333' }, Button: { ...managementTheme.components?.Button, defaultBorderColor: '#737373', defaultColor: '#111111' } },
};

export function ManagementTheme({ children }: PropsWithChildren) {
  const highContrast = useUserPreferenceStore(state => state.resolvedPreferences.accessibility.highContrastMode === true);
  return (
    <ConfigProvider
      theme={highContrast ? highContrastTheme : managementTheme}
      datePicker={{ classNames: { popup: { root: 'management-date-popup' } } }}
    >
      {children}
    </ConfigProvider>
  );
}
