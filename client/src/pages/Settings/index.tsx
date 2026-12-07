import React, { useEffect, useState } from 'react';
import { Space, Typography } from 'antd';
import { useSearchParams } from 'react-router-dom';
import { useUserStore } from '../../stores/userStore';
import SettingsPage from './SettingsPage';
import Preferences from '../Preferences';

type SettingsSection = 'system' | 'preferences';

const SettingsHub: React.FC<{ initialSection?: SettingsSection }> = ({ initialSection = 'system' }) => {
  const [params, setParams] = useSearchParams();
  const canViewSystem = useUserStore(state => state.hasPermission('settings:view'));
  const requested = params.get('section');
  const section = !canViewSystem ? 'preferences' : requested === 'system' || requested === 'preferences' ? requested : initialSection;
  const [visited, setVisited] = useState<SettingsSection[]>([section]);
  useEffect(() => { setVisited(current => current.includes(section) ? current : [...current, section]); }, [section]);
  const select = (value: SettingsSection) => {
    setVisited(current => current.includes(value) ? current : [...current, value]);
    setParams(current => { const next = new URLSearchParams(current); next.set('section', value); return next; }, { replace: true });
  };
  return <div className="settings-hub">
    <Space direction="vertical" style={{ marginBottom: 20 }}>
      <div role="tablist" aria-label="设置范围" className="settings-hub-tabs">
        {canViewSystem && <button type="button" role="tab" id="settings-system-tab" aria-controls="settings-system-panel" aria-selected={section === 'system'} onClick={() => select('system')}>系统设置</button>}
        <button type="button" role="tab" id="settings-preferences-tab" aria-controls="settings-preferences-panel" aria-selected={section === 'preferences'} onClick={() => select('preferences')}>个人偏好</button>
      </div>
      <Typography.Text type="secondary">系统配置与个人偏好分别保存，切换时保留未保存的修改。</Typography.Text>
    </Space>
    {canViewSystem && <section role="tabpanel" id="settings-system-panel" aria-labelledby="settings-system-tab" hidden={section !== 'system'}>{(section === 'system' || visited.includes('system')) && <SettingsPage />}</section>}
    <section role="tabpanel" id="settings-preferences-panel" aria-labelledby="settings-preferences-tab" hidden={section !== 'preferences'}>{(section === 'preferences' || visited.includes('preferences')) && <Preferences />}</section>
  </div>;
};

export default SettingsHub;
