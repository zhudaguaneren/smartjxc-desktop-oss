import React, { useEffect, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Select,
  Space,
  Spin,
  Switch,
  Typography,
} from 'antd';
import { useUserPreferenceStore } from '../../stores/userPreferenceStore';
import { useUserStore } from '../../stores/userStore';
import {
  DEFAULT_USER_PREFERENCES,
  type UserPreferences,
} from '../../services/userPreferences';
import PreferenceGroupCard from './components/PreferenceGroupCard';
import './Preferences.css';

const homePages = [
  { label: '工作台', value: '/dashboard' },
  { label: '销售管理', value: '/sales', permission: 'sales:view' },
  { label: '采购管理', value: '/purchase', permission: 'purchases:view' },
  { label: '库存管理', value: '/stock', permission: 'stock:view' },
  {
    label: '财务管理',
    value: '/finance',
    permission: 'finance:view',
    management: true,
  },
];

const Preferences: React.FC = () => {
  const { message } = App.useApp();
  const { hasPermission, isManager } = useUserStore();
  const {
    loading,
    loaded,
    error,
    systemDefaults,
    resolvedPreferences,
    fetchPreferences,
    savePreferences,
    resetPreferences,
  } = useUserPreferenceStore();
  const [draft, setDraft] = useState<UserPreferences>(resolvedPreferences);
  const [saving, setSaving] = useState(false);
  const homeOptions = homePages.filter(
    (item) =>
      (!item.permission || hasPermission(item.permission)) &&
      (!item.management || isManager()),
  );
  const validHomePage = homeOptions.some(
    (item) => item.value === draft.layout.defaultHomePage,
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(resolvedPreferences);

  useEffect(() => {
    void fetchPreferences();
  }, [fetchPreferences]);
  useEffect(() => {
    setDraft(resolvedPreferences);
  }, [resolvedPreferences]);

  const update = <
    Group extends 'layout' | 'behavior' | 'accessibility',
    Key extends keyof UserPreferences[Group],
  >(
    group: Group,
    key: Key,
    value: UserPreferences[Group][Key],
  ) => {
    setDraft((current) => ({
      ...current,
      [group]: { ...current[group], [key]: value },
    }));
  };
  const save = async () => {
    setSaving(true);
    try {
      const overrides = Object.fromEntries(
        Object.entries(draft).map(([group, fields]) => [
          group,
          Object.fromEntries(
            Object.entries(fields as Record<string, unknown>).filter(
              ([key, value]) =>
                value !==
                (systemDefaults[group] as Record<string, unknown>)[key],
            ),
          ),
        ]),
      );
      await savePreferences(overrides);
      message.success('个人偏好已保存并生效');
    } catch {
      message.error('保存失败，修改已保留，请重试');
    } finally {
      setSaving(false);
    }
  };
  const reset = async () => {
    setSaving(true);
    try {
      await resetPreferences();
      message.success('已恢复默认偏好');
    } catch {
      message.error('恢复失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="preferences-shell preferences-page">
      <header className="management-page-heading preferences-page-heading">
        <h1>偏好设置</h1>
        <p>仅影响当前账号，点击保存后生效。</p>
      </header>
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            !loaded && (
              <Button onClick={() => void fetchPreferences()} loading={loading}>
                重试
              </Button>
            )
          }
        />
      )}
      <Spin spinning={loading && !loaded}>
        <fieldset className="preferences-fields" disabled={!loaded || loading || saving}>
          <PreferenceGroupCard
            title="界面与阅读"
            description="选择常用入口和适合自己的阅读方式。"
          >
            <label className="preferences-field">
              <span>默认首页</span>
              <Select
                aria-label="默认首页"
                disabled={!loaded || loading || saving}
                value={draft.layout.defaultHomePage}
                options={homeOptions}
                onChange={(value) => update('layout', 'defaultHomePage', value)}
              />
            </label>
            {!validHomePage && (
              <Alert
                type="warning"
                message="原首页当前不可访问，请选择其他首页。"
              />
            )}
            <label className="preferences-field">
              <span>界面密度</span>
              <Select
                aria-label="界面密度"
                disabled={!loaded || loading || saving}
                value={draft.layout.contentDensity}
                options={[
                  { label: '紧凑', value: 'compact' },
                  { label: '标准', value: 'standard' },
                  { label: '舒适', value: 'comfortable' },
                ]}
                onChange={(value) => update('layout', 'contentDensity', value)}
              />
            </label>
            <label className="preferences-field">
              <span>字体大小</span>
              <Select
                aria-label="字体大小"
                disabled={!loaded || loading || saving}
                value={draft.accessibility.fontScale}
                options={[0.9, 1, 1.1, 1.25].map((value) => ({
                  label: `${Math.round(value * 100)}%`,
                  value,
                }))}
                onChange={(value) =>
                  update('accessibility', 'fontScale', value)
                }
              />
            </label>
            <label className="preferences-field">
              <span>
                高对比度<small>增强文字和边框的辨识度</small>
              </span>
              <Switch
                aria-label="高对比度"
                disabled={!loaded || loading || saving}
                checked={draft.accessibility.highContrastMode}
                onChange={(value) =>
                  update('accessibility', 'highContrastMode', value)
                }
              />
            </label>
          </PreferenceGroupCard>
          <PreferenceGroupCard
            title="键盘操作"
            description="当前适用于采购录单页面。"
          >
            <label className="preferences-field">
              <span>回车键行为</span>
              <Select
                aria-label="回车键行为"
                disabled={!loaded || loading || saving}
                value={draft.behavior.enterKeyBehavior}
                options={[
                  { label: '跳到下一个字段', value: 'next' },
                  { label: '保持默认行为', value: 'noop' },
                  { label: '提交当前表单', value: 'submit' },
                ]}
                onChange={(value) =>
                  update('behavior', 'enterKeyBehavior', value)
                }
              />
            </label>
          </PreferenceGroupCard>
        </fieldset>
      </Spin>
      <Typography.Paragraph type="secondary" className="preferences-note">
        侧边栏自动记忆展开状态；每页条数在列表中调整并记忆。销售和采购列表可直接设置默认视图。
      </Typography.Paragraph>
      <div className="preferences-actions-bar preferences-actions">
        <Typography.Text type="secondary" role="status">
          {!loaded
            ? '等待加载账号偏好'
            : dirty
              ? '有未保存的修改'
              : error
                ? '同步失败，请重试'
                : '当前偏好已同步'}
        </Typography.Text>
        <Space wrap>
          <Button
            disabled={
              !loaded ||
              loading ||
              saving ||
              (!dirty &&
                JSON.stringify(resolvedPreferences) ===
                  JSON.stringify(DEFAULT_USER_PREFERENCES))
            }
            onClick={() => void reset()}
          >
            恢复默认
          </Button>
          <Button
            disabled={!dirty || loading || saving}
            onClick={() => setDraft(resolvedPreferences)}
          >
            放弃修改
          </Button>
          <Button
            type="primary"
            aria-label="保存偏好"
            loading={saving}
            disabled={!loaded || loading || !dirty || !validHomePage}
            onClick={() => void save()}
          >
            保存偏好
          </Button>
        </Space>
      </div>
    </div>
  );
};
export default Preferences;
