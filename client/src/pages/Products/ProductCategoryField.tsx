import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Input, Modal, TreeSelect } from 'antd';
import { categoryService, type Category } from '../../services/categories';
import { getSessionRevision } from '../../lib/sessionBoundary';

type Props = {
  id?: string;
  value?: number;
  onChange?: (value: number | undefined) => void;
  categories: Category[];
  loading: boolean;
  error: boolean;
  disabled: boolean;
  canCreate: boolean;
  onReload: () => void;
  onCreated: (category: Category) => boolean;
  'aria-describedby'?: string;
  'aria-required'?: boolean | 'true' | 'false';
  'aria-invalid'?: boolean | 'true' | 'false';
};
type CategoryNode = { title: string; value: number; children?: CategoryNode[] };
const treeData = (items: Category[]): CategoryNode[] => items.map(item => ({ title: item.name, value: item.id, children: item.children ? treeData(item.children) : undefined }));

export default function ProductCategoryField({ categories, loading, error, disabled, canCreate, onReload, onCreated, ...control }: Props) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [form] = Form.useForm<{ name: string }>();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const create = async ({ name }: { name: string }) => {
    const revision = getSessionRevision();
    setSaving(true); setFailure('');
    try {
      const result = await categoryService.createCategory({ name: name.trim(), parentId: null, sort: 0, status: 1 });
      if (!alive.current || revision !== getSessionRevision()) return;
      if (!result.success || !result.data) { setFailure(result.message || '创建失败，请重试'); return; }
      if (!onCreated(result.data)) return;
      control.onChange?.(result.data.id);
      setOpen(false); form.resetFields();
    } catch {
      if (alive.current && revision === getSessionRevision()) setFailure('创建失败，分类名称和商品草稿已保留，可重试。');
    } finally { if (alive.current && revision === getSessionRevision()) setSaving(false); }
  };
  return <div>
    <TreeSelect {...control} treeData={treeData(categories)} placeholder="请选择商品分类" loading={loading} disabled={disabled || loading || error} allowClear treeDefaultExpandAll style={{ width: '100%' }} />
    {error ? <Alert type="error" showIcon message="分类加载失败，请重试" action={<Button size="small" disabled={disabled || loading} onClick={onReload}>重试分类</Button>} /> : !loading && categories.length === 0 ? <p role="status">{canCreate ? '暂无分类，请先新建顶级分类。' : '暂无可用分类，请联系管理员维护。'}</p> : null}
    {canCreate && <Button type="link" size="small" disabled={disabled || loading || error} onClick={() => { setFailure(''); setOpen(true); }}>新建顶级分类</Button>}
    <Modal title="新建顶级分类" open={open} onCancel={() => { setOpen(false); setFailure(''); form.resetFields(); }} onOk={() => form.submit()} okText="创建并选中" cancelText="取消" confirmLoading={saving} cancelButtonProps={{ disabled: saving }} closable={!saving} keyboard={!saving} maskClosable={false} destroyOnClose>
      <p>创建后自动选中，继续填写当前商品。</p>
      {failure && <Alert type="error" showIcon message={failure} />}
      <Form name="product-inline-category" form={form} layout="vertical" onFinish={create} disabled={saving}>
        <Form.Item name="name" label="分类名称" rules={[{ required: true, whitespace: true, message: '请输入分类名称' }]}><Input placeholder="输入顶级分类名称" maxLength={50} /></Form.Item>
      </Form>
    </Modal>
  </div>;
}
