import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, ConfigProvider, Form, Input, InputNumber, message, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { customerService } from '../../services/customers';
import { productService } from '../../services/products';
import { salesService, type CreateSalesOrderPayload } from '../../services/sales';
import SearchSelect from '../../components/SearchSelect/index';
import { useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import { clientLogger } from '../../utils/logger';
import type { CustomerOption, DeliveryAddressId, DeliveryAddressOption, EditItem, ProductSearchOption, SalesOrder } from './salesDetailTypes';

const { Text } = Typography;
const { TextArea } = Input;

interface SalesOrderEditorProps {
  order: SalesOrder;
  onClose: () => void;
  onSaved: () => void;
}

const draftSignature = (customerId: number, remark: string, deliveryAddressId: DeliveryAddressId, items: EditItem[]) =>
  JSON.stringify({
    customerId, remark, deliveryAddressId: deliveryAddressId ?? null,
    items: items.map(item => ({
      itemId: item.itemId, productId: item.productId, price: item.price, quantity: item.quantity,
      itemRemark: item.itemRemark || '',
    })),
  });

// 编辑器保留打开时的单据快照，后台详情刷新不能重置尚未保存的输入。
export const SalesOrderEditor = ({ order: data, onClose, onSaved }: SalesOrderEditorProps) => {
  const [editCustomerId, setEditCustomerId] = useState<number>(data.customerId);
  const [editRemark, setEditRemark] = useState(data.remark || '');
  // 未重新选择地址时保留原单的收货快照。
  const [editDeliveryAddressId, setEditDeliveryAddressId] = useState<DeliveryAddressId>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [editLoading, setEditLoading] = useState(false);
  const submittingRef = useRef(false);
  const activeRef = useRef(true);
  const sessionRef = useRef(0);
  const [confirmation, confirmationContext] = Modal.useModal();
  const confirmationRef = useRef<ReturnType<typeof confirmation.confirm> | null>(null);
  const [editItems, setEditItems] = useState<EditItem[]>(() => data.items.map(item => ({
      itemId: item.id,
      productId: item.productId,
      name: item.snapshot_product_name || item.product.name,
      code: item.snapshot_product_code || item.product.code,
      price: Number(item.price),
      quantity: item.quantity,
      unit: item.snapshot_product_unit || item.product.unit,
      itemRemark: item.item_remark, // 从数据源取字段
      snapshot_address: item.snapshot_address,
      snapshot_branch_name: item.snapshot_branch_name,
      snapshot_contact_person: item.snapshot_contact_person,
      snapshot_contact_phone: item.snapshot_contact_phone
    })));
  const [initialSignature] = useState(() => draftSignature(editCustomerId, editRemark, editDeliveryAddressId, editItems));
  const dirty = initialSignature !== draftSignature(editCustomerId, editRemark, editDeliveryAddressId, editItems);
  useWorkspaceUnsavedChanges(dirty || editLoading);

  useLayoutEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      sessionRef.current += 1;
      confirmationRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    const session = sessionRef.current;
    void customerService.getAllCustomers().then((res) => {
      if (activeRef.current && session === sessionRef.current && res.success && res.data) setCustomers(res.data);
    }).catch((error) => {
      if (activeRef.current && session === sessionRef.current) clientLogger.error('加载销售编辑客户失败:', error);
    });
  }, []);

  const fetchProductOptions = async (keyword: string): Promise<ProductSearchOption[]> => {
    const res = keyword
      ? await productService.searchProducts(keyword)
      : await productService.getAllProducts();
    if (res.success && res.data) {
      return res.data.map((product) => ({
        label: (
          <div style={{ display: 'flex', justifyContent: 'space-between', background: 'var(--management-surface-bg, #f5f5f5)', borderRadius: 6, padding: '4px 8px' }}>
            <span>
              {product.name} <Text type="secondary">({product.code})</Text>
            </span>
            <Space size="small">
              <Tag color="blue">¥{Number(product.salePrice ?? product.price ?? 0).toFixed(2)}</Tag>
              <Tag color={(product.stockQty ?? 0) > 0 ? 'green' : 'red'}>
                库存: {product.stockQty ?? 0}
              </Tag>
            </Space>
          </div>
        ),
        value: product.id,
        data: product,
      }));
    }
    return [];
  };

  const handleEditProductSelect = (
    _value: number | string | undefined,
    option: ProductSearchOption | null,
  ) => {
    const product = option?.data;
    if (!product) return;
    if (editItems.find(i => i.productId === product.id)) {
      setEditItems(editItems.map(item => item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item));
      message.info('该商品已在列表中，数量+1');
    } else {
      setEditItems([
        ...editItems,
        {
          productId: product.id,
          name: product.name,
          price: Number(product.salePrice ?? product.price ?? 0),
          quantity: 1,
          unit: product.unit || '',
          code: product.code,
          itemRemark: '',
        }
      ]);
    }
  };

  const updateEditItem = <K extends 'price' | 'quantity' | 'itemRemark'>(
    index: number,
    field: K,
    value: EditItem[K],
  ) => {
    const newItems = [...editItems];
    newItems[index] = { ...newItems[index], [field]: value };
    setEditItems(newItems);
  };

  const removeEditItem = (index: number) => setEditItems(editItems.filter((_, i) => i !== index));

  const editSummary = useMemo(() => ({
    totalAmount: editItems.reduce((sum, item) => sum + item.price * item.quantity, 0),
    totalQty: editItems.reduce((sum, item) => sum + item.quantity, 0)
  }), [editItems]);

  const handleClose = () => {
    if (submittingRef.current || !activeRef.current || confirmationRef.current) return;
    if (!dirty) {
      sessionRef.current += 1;
      onClose();
      return;
    }
    const session = sessionRef.current;
    const dialog = confirmation.confirm({
      title: '放弃未保存的修改？',
      content: '关闭后，本次修改将不会保存。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      okButtonProps: { danger: true },
      onOk: () => {
        if (submittingRef.current || !activeRef.current || session !== sessionRef.current) return;
        sessionRef.current += 1;
        onClose();
      },
      afterClose: () => { if (confirmationRef.current === dialog) confirmationRef.current = null; },
    });
    confirmationRef.current = dialog;
  };

  const handleSubmitEdit = async () => {
    if (submittingRef.current || !activeRef.current || confirmationRef.current) return;
    if (!editCustomerId) { message.error('请选择客户'); return; }
    if (editItems.length === 0) { message.error('请添加商品'); return; }

    submittingRef.current = true;
    setEditLoading(true);
    const session = sessionRef.current;
    try {
      const res = await salesService.updateSalesOrder(data.id, {
        customerId: editCustomerId,
        items: editItems.map(item => ({
          itemId: item.itemId,
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
          itemRemark: item.itemRemark || undefined,
        })),
        remark: editRemark,
        snapshot_customer_address: (() => {
          if (!editDeliveryAddressId) return undefined;
          const customer = customers.find(c => c.id === editCustomerId);
          if (!customer) return undefined;

          if (editDeliveryAddressId === 'primary') return customer.address;
          if (typeof editDeliveryAddressId !== 'number') return undefined;
          const addr = customer.addresses?.find((address) => address.id === editDeliveryAddressId);
          return addr?.address;
        })()
      } as Partial<CreateSalesOrderPayload>);
      if (res.success && activeRef.current && session === sessionRef.current) { message.success('修改成功'); onSaved(); }
    } finally {
      if (activeRef.current && session === sessionRef.current) {
        submittingRef.current = false;
        setEditLoading(false);
      }
    }
  };

  return (
      <Modal title="修改销售单" open onCancel={handleClose} closable={!editLoading} maskClosable={!editLoading} keyboard={!editLoading} cancelButtonProps={{ disabled: editLoading }} onOk={handleSubmitEdit} confirmLoading={editLoading} width={800} okText="保存修改">
        {confirmationContext}
        <ConfigProvider componentDisabled={editLoading}>
        <Form layout="vertical">
          <Form.Item label="客户" required>
            <Select showSearch placeholder="选择客户" value={editCustomerId} onChange={(v) => setEditCustomerId(v)} filterOption={(input, option) => String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())} options={customers.map(c => ({ value: c.id, label: c.shortName || c.name }))} />
          </Form.Item>
          <Form.Item label="添加商品">
            <SearchSelect placeholder="搜索商品名称或编码" fetchOptions={fetchProductOptions} fetchOnEmptySearch onChange={handleEditProductSelect} value={null} style={{ width: '100%' }} />
          </Form.Item>
          <Table dataSource={editItems} rowKey={(item) => item.itemId !== undefined ? `item-${item.itemId}` : `product-${item.productId}`} pagination={false} size="small" columns={[
            { title: '商品', dataIndex: 'name', render: (v: string, r: EditItem) => <span>{v} <Text type="secondary">({r.code})</Text></span> },
            { title: '单位', dataIndex: 'unit', width: 60, align: 'center' },
            { title: '单价', dataIndex: 'price', width: 120, render: (v: number, _: EditItem, index: number) => <InputNumber min={0} precision={2} value={v} onChange={(val) => updateEditItem(index, 'price', val ?? 0)} style={{ width: 100 }} /> },
            { title: '数量', dataIndex: 'quantity', width: 120, render: (v: number, _: EditItem, index: number) => <InputNumber min={1} value={v} onChange={(val) => updateEditItem(index, 'quantity', val ?? 1)} style={{ width: 80 }} /> },
            { title: '金额', width: 100, render: (_value: unknown, record: EditItem) => <Text>¥{(record.price * record.quantity).toFixed(2)}</Text> },
            { title: '备注', dataIndex: 'itemRemark', width: 120, render: (v: string, _: EditItem, index: number) => <Input value={v || ''} onChange={(e) => updateEditItem(index, 'itemRemark', e.target.value)} placeholder="备注" size="small" /> },
            { title: '', width: 50, render: (_value: unknown, _record: EditItem, index: number) => <Button type="link" danger icon={<DeleteOutlined />} onClick={() => removeEditItem(index)} /> },
          ]}
            summary={() => (
              <Table.Summary>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={3}><Text strong>合计: {editSummary.totalQty} 件</Text></Table.Summary.Cell>
                  <Table.Summary.Cell index={1} colSpan={3}><Text strong type="danger">¥{editSummary.totalAmount.toFixed(2)}</Text></Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
          <Form.Item label="备注" style={{ marginTop: 16 }}>
            <TextArea rows={2} value={editRemark} onChange={(e) => setEditRemark(e.target.value)} placeholder="可选填备注" />
          </Form.Item>
          <Form.Item label="送货地址 (打印显示)">
            <Select
              placeholder="请选择送货地址"
              value={editDeliveryAddressId}
              onChange={setEditDeliveryAddressId}
              options={(() => {
                const customer = customers.find(c => c.id === editCustomerId);
                if (!customer) return [];
                const opts: DeliveryAddressOption[] = [
                  { label: `注册地址 (${customer.address || '无'})`, value: 'primary' }
                ];
                if (customer.addresses) {
                  customer.addresses.forEach((address) => {
                    const branchLabel = address.branchName ? `[${address.branchName}] ` : '';
                    opts.push({
                      label: `${branchLabel}${address.address} (${address.contactPerson || '-'})`,
                      value: address.id
                    });
                  });
                }
                return opts;
              })()}
              allowClear
            />
            <div style={{ marginTop: 8 }}>
              <Text type="secondary">当前地址: {data?.snapshot_customer_address || data?.customer?.address || '-'}</Text>
            </div>
          </Form.Item>
        </Form>
        </ConfigProvider>
      </Modal>

  );
};
