import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Form,
  Button,
  Card,
  Grid,
  notification,
  Spin,
  Typography,
  Skeleton,
  Modal,
  Tag,
  Collapse,
} from 'antd';
import {
  SaveOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import {
  fetchSystemConfigs,
  updateSystemConfigs,
  resetSystemConfigs,
  type SettingsResetScope,
  type SystemConfigItem,
  type SystemConfigMap,
  type SystemConfigValue,
} from '../../services/settings';
import { useUserStore } from '../../stores/userStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { clientLogger } from '../../utils/logger';
import { buildSettingsTabItems, sectionMeta } from './settingsSections';
import { buildSettingsPreview, hasSettingsChanges, mergeSettingsReset } from './settingsFormUtils';
import './Settings.css';
import ApiAccessPanel from './ApiAccessPanel';

const { Title, Text } = Typography;
type SettingsFormValues = Record<string, SystemConfigValue>;
type ErrorWithStatus = {
  message?: string;
  response?: {
    status?: number;
    data?: {
      message?: string;
    };
  };
};

const getErrorStatus = (error: unknown) =>
  typeof error === 'object' && error !== null && 'response' in error
    ? (error as ErrorWithStatus).response?.status
    : undefined;

const getErrorMessageText = (error: unknown) => {
  if (typeof error === 'string' && error.trim()) return error;
  if (typeof error === 'object' && error !== null) {
    const maybeError = error as ErrorWithStatus;
    if (maybeError.response?.data?.message) {
      return maybeError.response.data.message;
    }

    if (typeof maybeError.message === 'string' && maybeError.message.trim()) {
      return maybeError.message;
    }
  }

  return '操作失败';
};

const configTypeMap: Record<string, SystemConfigItem['type']> = {
  system_name: 'string',
  company_name: 'string',
  company_address: 'string',
  company_phone: 'string',
  sidebar_style: 'string',
  enable_stock_warning: 'boolean',
  print_footer: 'string',
  order_prefix_purchase: 'string',
  order_prefix_sales: 'string',
  order_prefix_quote: 'string',
  quote_valid_days: 'number',
  code_prefix_supplier: 'string',
  code_prefix_customer: 'string',
  code_prefix_product: 'string',
  // 打印设置
  print_paper_size: 'string',
  print_margin_top: 'number',
  print_margin_bottom: 'number',
  print_margin_left: 'number',
  print_margin_right: 'number',
  print_font_size: 'number',
  print_header_align: 'string',
  print_show_company_info: 'boolean',
  print_show_remark: 'boolean',
  print_table_style: 'string',
  print_footer_enabled_purchase: 'boolean',
  print_footer_enabled_sales: 'boolean',
  print_footer_enabled_quote: 'boolean',
  print_footer_enabled_delivery: 'boolean',
};

const Settings: React.FC = () => {
  const [form] = Form.useForm<SettingsFormValues>();
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);
  const baselineRef = useRef<SettingsFormValues>({});
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [lastSaveTime, setLastSaveTime] = useState<string | null>(null);
  const screens = Grid.useBreakpoint();
  const tabPosition = screens.lg ? 'left' : 'top';
  const { hasPermission, isAdmin, user } = useUserStore();
  const { fetchSettings: refreshGlobalSettings } = useSettingsStore();

  // 打印预览参数状态
  const [previewParams, setPreviewParams] = useState(() => buildSettingsPreview({}));
  const [activeSectionKey, setActiveSectionKey] = useState('basic');

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetchSystemConfigs();
      if (res.success && res.data) {
        const settingsData: SystemConfigMap = res.data;
        const formValues: SettingsFormValues = {};
        Object.values(settingsData).forEach((item) => {
          if (item.key in configTypeMap) formValues[item.key] = item.value;
        });
        form.setFieldsValue(formValues);
        baselineRef.current = formValues;
        setHasChanges(false);
        setSettingsLoaded(true);

        // 同步初始化预览参数
        setPreviewParams(buildSettingsPreview(formValues));
      } else {
        notification.error({
          message: '加载失败',
          description: res.message || '获取配置失败',
        });
      }
    } catch (error) {
      if (getErrorStatus(error) !== 401) {
        notification.error({
          message: '加载失败',
          description: '获取系统配置失败',
        });
        clientLogger.error('获取系统配置失败:', error);
      }
    } finally {
      setInitialLoading(false);
    }
  }, [form]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  // 监听表单变化
  const handleFormChange = (_changed: Record<string, unknown>, allValues: Record<string, unknown>) => {
    setHasChanges(hasSettingsChanges(allValues as SettingsFormValues, baselineRef.current));
    setPreviewParams(prev => ({
      ...prev,
      ...buildSettingsPreview(allValues, prev),
    }));
  };

  const onFinish = async (values: SettingsFormValues) => {
    setLoading(true);
    try {
      const updatedConfigs: SystemConfigItem[] = Object.keys(values).filter(key => key in configTypeMap).map((key) => {
        const field = form.getFieldInstance(key);
        const type = configTypeMap[key] || 'string';
        return {
          key: key,
          value: values[key],
          type: type,
          description: field?.props?.label || '',
        };
      });

      const res = await updateSystemConfigs(updatedConfigs);
      if (res.success) {
        notification.success({
          message: '保存成功',
          description: '系统配置已更新',
          icon: <CheckCircleOutlined style={{ color: '#22c55e' }} />,
        });
        setHasChanges(false);
        setLastSaveTime(new Date().toLocaleString('zh-CN'));
        await fetchSettings();
        await refreshGlobalSettings();
      } else {
        notification.error({
          message: '保存失败',
          description: res.message || '保存失败',
        });
      }
    } catch (error) {
      if (getErrorStatus(error) !== 401) {
        notification.error({
          message: '保存失败',
          description: '更新系统配置失败',
        });
        clientLogger.error('更新系统配置失败:', error);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleReset = (scope: SettingsResetScope) => {
    const scopeNames = { basic: '基本设置的侧边栏风格', params: '业务规则', print: '打印设置', all: '全部系统设置' };
    Modal.confirm({
      title: `恢复${scopeNames[scope]}默认值？`,
      content: scope === 'all'
        ? '将清空公司名称、地址和电话，并恢复系统名称、侧边栏风格、业务规则及打印参数。所有未保存的修改也会被覆盖。'
        : scope === 'basic'
          ? '仅恢复侧边栏风格，公司资料和系统名称保持不变。操作立即生效。'
          : `将恢复${scopeNames[scope]}默认值并覆盖该模块未保存的修改，其他模块保持不变。操作立即生效。`,
      okText: '确认恢复',
      cancelText: '取消',
      okButtonProps: { danger: scope === 'all' },
      onOk: async () => {
        setLoading(true);
        try {
          const res = await resetSystemConfigs(scope, scope === 'all');
          if (!res.success || !res.data) throw new Error(res.message || '恢复默认值失败');
          const defaults = Object.fromEntries(Object.values(res.data).map(item => [item.key, item.value]));
          const next = mergeSettingsReset(form.getFieldsValue(true), baselineRef.current, defaults);
          baselineRef.current = next.baseline;
          form.setFieldsValue(next.values);
          handleFormChange({}, next.values);
          setHasChanges(next.hasChanges);
          setLastSaveTime(new Date().toLocaleString('zh-CN'));
          await refreshGlobalSettings();
          notification.success({ message: '已恢复默认值', description: `${scopeNames[scope]}已更新` });
        } catch (error) {
          notification.error({ message: '恢复失败', description: getErrorMessageText(error) });
          throw error;
        } finally {
          setLoading(false);
        }
      },
    });
  };

  const canEdit = settingsLoaded && hasPermission('settings:manage');

  const tabItems = [...buildSettingsTabItems({
    canEdit,
    previewParams,
    setPreviewParams,
    setHasChanges,
    form,
  }), ...(isAdmin() ? [{ key: 'api-access', label: 'API 接入', children: <ApiAccessPanel key={user?.id} /> }] : [])];

  const activeSection = tabItems.find((item) => item.key === activeSectionKey) ?? tabItems[0];
  const actionTitle = hasChanges ? '有未保存的更改' : '当前配置已同步';
  const actionSubtitle = canEdit
    ? hasChanges
      ? '保存后将应用当前修改。'
      : lastSaveTime
        ? `最近一次保存时间：${lastSaveTime}`
        : '修改任意配置后，可在底部操作栏统一保存。'
    : '当前账号可查看系统设置，但没有修改权限。';

  // 骨架屏加载状态
  if (initialLoading) {
    return (
      <div className="settings-shell" data-tab-position={tabPosition}>
        <div className="settings-page">
          <div className="settings-page-inner">
            <Skeleton active paragraph={{ rows: 2 }} style={{ marginBottom: 32 }} />
            <Card className="settings-card" bordered={false}>
              <div className="settings-skeleton">
                <Skeleton active avatar={{ shape: 'square', size: 48 }} paragraph={{ rows: 0 }} />
                <Skeleton active paragraph={{ rows: 4 }} />
              </div>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="settings-shell" data-tab-position={tabPosition}>
      <div className="settings-page">
        <div className="settings-page-inner">
        <div className="settings-hero">
          <div className="settings-hero-copy">
            <Title level={1} className="settings-title">
              系统设置
            </Title>
            <Text className="settings-subtitle">
              维护公司资料、业务规则、单据打印和 API 接入。
            </Text>
          </div>
          {!canEdit && <Tag>只读</Tag>}
        </div>

        <Spin spinning={loading}>
          <Form
            form={form}
            layout="vertical"
            onFinish={onFinish}
            onValuesChange={handleFormChange}
            className="settings-form"
            initialValues={{
              system_name: 'SmartJXC 智能进销存',
              sidebar_style: 'dark',
                                      enable_stock_warning: true,
              order_prefix_purchase: 'PO',
              order_prefix_sales: 'SO',
              code_prefix_supplier: 'SUP',
              code_prefix_customer: 'C',
              code_prefix_product: 'SP',
              // 打印设置默认值
              print_paper_size: 'A4',
              print_margin_top: 10,
              print_margin_bottom: 10,
              print_margin_left: 8,
              print_margin_right: 8,
              print_font_size: 10,
              print_header_align: 'left',
              print_show_company_info: true,
              print_show_remark: true,
              print_table_style: 'bordered',
            }}
          >
            <div className="settings-workspace">
              <aside className="settings-workspace-nav" aria-label="配置导航">
                <div className="settings-workspace-navHeader">
                  <div className="settings-workspace-navEyebrow">配置导航</div>
                </div>

                <div className="settings-nav-list">
                  {tabItems.map((item) => {
                    const profile = sectionMeta[item.key as keyof typeof sectionMeta];
                    const isActive = item.key === activeSection.key;

                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`settings-nav-item${isActive ? ' is-active' : ''}`}
                        onClick={() => setActiveSectionKey(item.key)}
                        aria-pressed={isActive}
                      >
                        <span className="settings-nav-item__icon">{profile.icon}</span>
                        <span className="settings-nav-item__body">
                          <span className="settings-nav-item__title">{profile.title}</span>
                          <span className="settings-nav-item__desc">{profile.shortDescription}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

              </aside>

              <section className="settings-workspace-main">
                <div className="settings-workspace-mainBody">
                  {tabItems.map((item) => (
                    <div
                      key={item.key}
                      className={`settings-workspace-section${item.key === activeSection.key ? '' : ' is-hidden'}`}
                      aria-hidden={item.key !== activeSection.key}
                    >
                      {(item.key !== 'api-access' || item.key === activeSection.key) && item.children}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </Form>
        </Spin>

        {activeSection.key !== 'api-access' && <div
          className="settings-actions-bar"
          role="status"
          data-dirty={hasChanges ? 'true' : 'false'}
        >
          <div className="settings-actions-bar__status">
            <span
              className={`settings-actions-bar__dot${hasChanges ? ' is-warning' : ' is-success'}`}
            />
            <div>
              <div className="settings-actions-bar__title">{actionTitle}</div>
              <div className="settings-actions-bar__subtitle">{actionSubtitle}</div>
            </div>
          </div>
          {canEdit && (
            <div className="settings-actions-bar__buttons">
              <Button
                className="btn-reset"
                onClick={() => handleReset(activeSectionKey as Exclude<SettingsResetScope, 'all'>)}
                loading={loading}
                disabled={loading}
                icon={<ReloadOutlined />}
              >
                {activeSectionKey === 'basic' ? '恢复默认风格' : '恢复当前模块默认值'}
              </Button>
              <Button
                type="primary"
                className={`btn-save ${hasChanges ? 'has-changes' : ''}`}
                onClick={() => form.submit()}
                loading={loading}
                disabled={loading || !hasChanges}
                icon={<SaveOutlined />}
              >
                保存更改
              </Button>
            </div>
          )}
        </div>}

        {canEdit && activeSectionKey === 'basic' && (
          <Collapse
            className="settings-advanced"
            items={[{
              key: 'reset-all',
              label: '高级操作',
              children: <>
                <Typography.Paragraph type="secondary">
                  全量恢复会清空公司资料，并恢复系统名称、界面风格、业务规则和打印参数，请谨慎操作。
                </Typography.Paragraph>
                <Button danger disabled={loading} onClick={() => handleReset('all')}>恢复全部系统设置默认值</Button>
              </>,
            }]}
          />
        )}


        </div>
      </div>
    </div>
  );
};

export default Settings;
