import React, { type PropsWithChildren } from 'react';
import { ConfigProvider } from 'antd';
import type { ThemeConfig } from 'antd';
import { useUserPreferenceStore } from '../../stores/userPreferenceStore';
import './RefinedWorkspace.css';

const refinedTheme: ThemeConfig = {
  token: {
    colorPrimary: '#4263a5',
    colorPrimaryHover: '#36558e',
    colorPrimaryActive: '#2e497b',
    colorText: '#25272c',
    colorTextSecondary: '#666b75',
    colorTextPlaceholder: '#737984',
    colorBorder: '#d9dde3',
    colorBorderSecondary: '#e7e9ed',
    colorBgContainer: '#ffffff',
    colorBgLayout: '#f7f8fa',
    borderRadius: 6,
    borderRadiusLG: 10,
  },
  components: {
    Button: { fontWeight: 500, defaultShadow: 'none', primaryShadow: 'none' },
    Table: { headerBg: '#fafbfc', headerColor: '#666b75', rowHoverBg: '#f6f8fb' },
    Tabs: { itemColor: '#666b75', itemSelectedColor: '#4263a5' },
    Segmented: { trackBg: '#f0f2f5', itemSelectedBg: '#ffffff' },
  },
};

const highContrastTheme: ThemeConfig = {
  ...refinedTheme,
  token: {
    ...refinedTheme.token,
    colorText: '#111111',
    colorTextSecondary: '#333333',
    colorTextPlaceholder: '#4a4a4a',
    colorBorder: '#737373',
    colorBorderSecondary: '#737373',
  },
  components: {
    ...refinedTheme.components,
    Table: { ...refinedTheme.components?.Table, headerColor: '#333333' },
    Tabs: { ...refinedTheme.components?.Tabs, itemColor: '#333333' },
  },
};

/** 后台页面共享主题，字号、密度、动效与高对比偏好继续继承。 */
export function RefinedWorkspace({ children, className = '' }: PropsWithChildren<{ className?: string }>) {
  const highContrast = useUserPreferenceStore(state => state.resolvedPreferences.accessibility.highContrastMode === true);

  return (
    <ConfigProvider theme={highContrast ? highContrastTheme : refinedTheme}>
      <div className={`refined-workspace ${className}`}>{children}</div>
    </ConfigProvider>
  );
}
