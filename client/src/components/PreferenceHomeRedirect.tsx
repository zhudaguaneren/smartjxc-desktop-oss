import React from 'react';
import { Spin } from 'antd';
import { Navigate } from 'react-router-dom';
import { useUserPreferenceStore } from '../stores/userPreferenceStore';

/** 等账号偏好加载后再确定首页，避免刷新或自动登录时抢先跳到仪表盘。 */
export function PreferenceHomeRedirect({ to }: { to?: string }) {
  const { loaded, error, resolvedPreferences } = useUserPreferenceStore();
  if (!loaded && !error) {
    return (
      <div role="status" style={{ padding: 40, textAlign: 'center' }}>
        <Spin />
        <p>正在加载个人偏好…</p>
      </div>
    );
  }
  return (
    <Navigate to={to || resolvedPreferences.layout.defaultHomePage} replace />
  );
}
