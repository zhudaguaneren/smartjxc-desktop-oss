import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Checkbox, Form, Input, InputNumber, Modal, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import { ApiOutlined, DownloadOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  apiAccessService,
  type ApiAccessKey,
  type ApiAccessMeta,
  type CreateApiAccessKeyInput,
} from '../../services/apiAccess';
import { getRequestErrorMessage } from '../../utils/requestError';

const formatDate = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN') : '尚未使用';

export default function ApiAccessPanel() {
  const [form] = Form.useForm<CreateApiAccessKeyInput>();
  const [meta, setMeta] = useState<ApiAccessMeta | null>(null);
  const [keys, setKeys] = useState<ApiAccessKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const mounted = useRef(false);
  const requestSequence = useRef(0);
  const keyMutationInFlight = useRef(false);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const [metaResponse, keysResponse] = await Promise.all([apiAccessService.getMeta(), apiAccessService.getKeys()]);
      if (!mounted.current || sequence !== requestSequence.current) return;
      if (!metaResponse.success || !metaResponse.data) throw new Error(metaResponse.message || '获取接入信息失败');
      if (!keysResponse.success || !keysResponse.data) throw new Error(keysResponse.message || '获取凭证失败');
      setMeta(metaResponse.data);
      setKeys(keysResponse.data);
    } catch (cause) {
      if (mounted.current && sequence === requestSequence.current) setError(getRequestErrorMessage(cause, '加载 API 接入失败'));
    } finally {
      if (mounted.current && sequence === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; requestSequence.current += 1; };
  }, [load]);

  const createKey = async (values: CreateApiAccessKeyInput) => {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const response = await apiAccessService.createKey({ ...values, name: values.name.trim() });
      if (!mounted.current) return;
      if (!response.success || !response.data) throw new Error(response.message || '创建凭证失败');
      setKeys(previous => [response.data!.key, ...previous]);
      setCreatedToken(response.data.token);
      setCreateOpen(false);
      form.resetFields();
    } catch (cause) {
      if (mounted.current) setCreateError(getRequestErrorMessage(cause, '创建失败，请刷新列表确认后再重试'));
    } finally {
      if (mounted.current) setCreating(false);
    }
  };

  const revokeKey = async (id: number) => {
    if (keyMutationInFlight.current || loading) return;
    keyMutationInFlight.current = true;
    setRevokingId(id);
    setError(null);
    try {
      const response = await apiAccessService.revokeKey(id);
      if (!mounted.current) return;
      if (!response.success) throw new Error(response.message || '撤销凭证失败');
      setKeys(previous => previous.map(key => key.id === id ? { ...key, revokedAt: new Date().toISOString() } : key));
    } catch (cause) {
      if (mounted.current) setError(getRequestErrorMessage(cause, '撤销凭证失败'));
    } finally {
      keyMutationInFlight.current = false;
      if (mounted.current) setRevokingId(null);
    }
  };

  const deleteKeyRecord = async (key: ApiAccessKey) => {
    if (!key.revokedAt || keyMutationInFlight.current || loading) return;
    keyMutationInFlight.current = true;
    setDeletingId(key.id);
    setError(null);
    try {
      const response = await apiAccessService.deleteKeyRecord(key.id);
      if (!mounted.current) return;
      if (!response.success) throw new Error(response.message || '删除凭证记录失败');
      setKeys(previous => previous.filter(record => record.id !== key.id));
    } catch (cause) {
      if (mounted.current) setError(getRequestErrorMessage(cause, '删除凭证记录失败'));
    } finally {
      keyMutationInFlight.current = false;
      if (mounted.current) setDeletingId(null);
    }
  };

  const downloadOpenApi = async () => {
    setDownloading(true);
    setError(null);
    try {
      const document = await apiAccessService.getOpenApi();
      if (!mounted.current) return;
      const specification = { ...document, servers: [{ url: new URL('/api/open/v1', window.location.origin).href }] };
      const url = URL.createObjectURL(new Blob([JSON.stringify(specification, null, 2)], { type: 'application/json' }));
      const link = window.document.createElement('a');
      link.href = url;
      link.download = 'smartjxc-openapi-v1.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      if (mounted.current) setError(getRequestErrorMessage(cause, '下载 OpenAPI 文档失败'));
    } finally {
      if (mounted.current) setDownloading(false);
    }
  };

  const baseUrl = new URL(meta?.basePath || '/api/open/v1', window.location.origin).href;
  const scopeLabels = new Map(meta?.scopes.map(scope => [scope.key, scope.label]));
  const keyMutationPending = revokingId !== null || deletingId !== null;

  return (
    <Card className="settings-card" bordered={false}>
      <div className="section-header">
        <div className="section-icon-wrapper"><ApiOutlined /></div>
        <div>
          <Typography.Title level={2} className="section-title">API 接入</Typography.Title>
          <div className="section-subtitle">为 AI 智能体创建独立的只读查询凭证</div>
        </div>
      </div>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Alert type="info" showIcon message="第一版仅支持只读查询" description="可按需授权商品、库存、客户、供应商、销售单和采购单查询。凭证不能新增、修改、删除或审批业务数据。这里只显示当前管理员创建的凭证。" />
        {error && <Alert type="error" showIcon message={error} />}
        <Space wrap className="settings-api-toolbar">
          <Button type="primary" icon={<PlusOutlined />} disabled={!meta || loading} onClick={() => { setCreateError(null); setCreateOpen(true); }}>创建 API 凭证</Button>
          <Button icon={<ReloadOutlined />} loading={loading} disabled={creating || keyMutationPending} onClick={() => void load()}>刷新列表</Button>
          <Button icon={<DownloadOutlined />} loading={downloading} onClick={() => void downloadOpenApi()}>下载 OpenAPI 文档</Button>
        </Space>
        <Table<ApiAccessKey>
          rowKey="id"
          loading={loading}
          dataSource={keys}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: 940 }}
          locale={{ emptyText: '还没有 API 凭证，创建后即可配置到智能体平台。' }}
          columns={[
            { title: '名称', dataIndex: 'name', width: 170 },
            { title: '查询范围', dataIndex: 'scopes', width: 210, render: (scopes: string[]) => <Space size={[0, 4]} wrap>{scopes.map(scope => <Tag key={scope}>{scopeLabels.get(scope) || scope}</Tag>)}</Space> },
            { title: '有效期至', dataIndex: 'expiresAt', width: 180, render: formatDate },
            { title: '最近使用', dataIndex: 'lastUsedAt', width: 180, render: formatDate },
            { title: '状态', width: 90, render: (_, key) => key.revokedAt ? <Tag>已撤销</Tag> : Date.parse(key.expiresAt) <= Date.now() ? <Tag color="warning">已过期</Tag> : key.invalidated ? <Tag color="error" title="账号安全信息已变更，请重新创建凭证">已失效</Tag> : <Tag color="success">有效</Tag> },
            { title: '操作', width: 90, render: (_, key) => key.revokedAt ? (
              <Popconfirm key="delete" title="删除此 API 凭证记录？" description="删除后该凭证记录将从列表移除，相关审计日志仍会保留。" okText="确认删除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => deleteKeyRecord(key)}>
                <Button type="link" danger disabled={loading || keyMutationPending} loading={deletingId === key.id}>删除</Button>
              </Popconfirm>
            ) : (
              <Popconfirm key="revoke" title="撤销此 API 凭证？" description="撤销后，使用该凭证的智能体将无法继续查询。" okText="确认撤销" cancelText="取消" onConfirm={() => revokeKey(key.id)}>
                <Button type="link" danger disabled={loading || keyMutationPending} loading={revokingId === key.id}>撤销</Button>
              </Popconfirm>
            ) },
          ]}
        />
        <div className="settings-api-guide">
          <Typography.Title level={3}>连接智能体</Typography.Title>
          <Typography.Paragraph>将 OpenAPI 文档导入支持 HTTP 工具的平台，认证方式选择 Bearer Token，并填入创建时获得的 API 凭证。文档不包含凭证。</Typography.Paragraph>
          <Typography.Paragraph>接口地址：<Typography.Text code copyable>{baseUrl}</Typography.Text></Typography.Paragraph>
          <Typography.Paragraph type="secondary">请将接口地址替换为智能体可访问的部署地址；远程调用使用 HTTPS。以下示例需要授权商品查询。</Typography.Paragraph>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{`GET ${baseUrl}/products?page=1&pageSize=20\nAuthorization: Bearer <API_TOKEN>`}</pre>
        </div>
      </Space>
      <Modal rootClassName="settings-api-dialog" title="创建只读 API 凭证" open={createOpen} onCancel={() => { if (!creating) { setCreateOpen(false); form.resetFields(); setCreateError(null); } }} onOk={() => form.submit()} okText="创建凭证" cancelText="取消" confirmLoading={creating} closable={!creating} maskClosable={!creating} cancelButtonProps={{ disabled: creating }} destroyOnHidden>
        {createError && <Alert type="error" showIcon message={createError} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" initialValues={{ expiresInDays: 90, scopes: [] }} onFinish={createKey} preserve={false}>
          <Form.Item name="name" label="凭证名称" rules={[{ required: true, whitespace: true, message: '请输入凭证名称' }, { max: 80, message: '名称不能超过 80 个字符' }]}><Input placeholder="例如：库存查询智能体" maxLength={80} autoComplete="off" disabled={creating} /></Form.Item>
          <Form.Item name="scopes" label="允许查询的范围" rules={[{ type: 'array', min: 1, required: true, message: '请至少选择一个查询范围' }]}><Checkbox.Group options={meta?.scopes.map(scope => ({ value: scope.key, label: scope.label }))} disabled={creating} /></Form.Item>
          <Form.Item name="expiresInDays" label="有效期" rules={[{ required: true, message: '请输入有效期' }, { type: 'integer', min: 1, max: 365, message: '有效期为 1 至 365 天的整数' }]}><InputNumber min={1} max={365} precision={0} addonAfter="天" disabled={creating} /></Form.Item>
        </Form>
      </Modal>
      <Modal rootClassName="settings-api-dialog" title="API 凭证已创建" open={createdToken !== null} onCancel={() => setCreatedToken(null)} footer={<Button type="primary" onClick={() => setCreatedToken(null)}>已保存，关闭</Button>} maskClosable={false} destroyOnHidden>
        <Alert type="warning" showIcon message="凭证只显示这一次，请立即复制并安全保存。" description="关闭后无法再次查看；如遗失，请撤销该凭证并重新创建。" style={{ marginBottom: 16 }} />
        {createdToken && <Typography.Paragraph code copyable={{ text: createdToken, tooltips: ['复制凭证', '已复制'] }} style={{ overflowWrap: 'anywhere' }}>{createdToken}</Typography.Paragraph>}
      </Modal>
    </Card>
  );
}
