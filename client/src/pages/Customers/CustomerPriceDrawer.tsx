import React, { useLayoutEffect, useRef, useState, useCallback } from 'react';
import {
  Drawer,
  Alert,
  Table,
  Button,
  Space,
  Input,
  InputNumber,
  message,
  Popconfirm,
  Typography,
} from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  DeleteOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  customerPriceService,
  type CustomerPrice as CustomerPriceRecord,
  type CustomerPriceSaveItem,
} from '../../services/customerPrices';
import { productService, type Product } from '../../services/products';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { getSessionRevision, subscribeSessionChange } from '../../lib/sessionBoundary';

const { Text } = Typography;

type CustomerPrice = Omit<CustomerPriceRecord, 'id'> & {
  id?: number;
  isNew?: boolean;
};

interface PriceSession {
  customerId: number;
  revision: number;
}

interface Props {
  open: boolean;
  customerId: number | null;
  customerName: string;
  onClose: () => void;
}

const CustomerPriceDrawer: React.FC<Props> = ({ open, customerId, customerName, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [mutation, setMutation] = useState<'save' | 'delete' | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [data, setData] = useState<CustomerPrice[]>([]);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [modifiedIds, setModifiedIds] = useState<Set<number>>(new Set());
  const sessionRef = useRef<PriceSession | null>(null);
  const mutationRef = useRef<PriceSession | null>(null);
  const readyRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const loadRequest = useLatestRequest();
  const searchRequest = useLatestRequest();
  const renderedSession = sessionRef.current;
  const saving = mutation === 'save';
  const disabled = !open || !renderedSession || loading || mutation !== null || loadError;

  const isCurrent = useCallback((session: PriceSession) => (
    sessionRef.current === session && session.revision === getSessionRevision()
  ), []);

  const invalidateSession = useCallback(() => {
    sessionRef.current = null;
    mutationRef.current = null;
    readyRef.current = false;
    loadRequest.invalidate();
    searchRequest.invalidate();
  }, [loadRequest, searchRequest]);

  const fetchPrices = useCallback(async (session: PriceSession) => {
    if (!isCurrent(session)) return;
    readyRef.current = false;
    setLoading(true);
    setLoadError(false);
    const outcome = await loadRequest.run(
      async () => {
        const res = await customerPriceService.getCustomerPrices(session.customerId, { silentError: true });
        if (!res.success) throw new Error('获取客户专属价格失败');
        return res.data || [];
      },
      (prices) => {
        if (!isCurrent(session)) return;
        setData(prices);
        readyRef.current = true;
      },
      () => { if (isCurrent(session)) setLoadError(true); },
    );
    if (outcome.isLatest && isCurrent(session)) setLoading(false);
  }, [isCurrent, loadRequest]);

  useLayoutEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useLayoutEffect(() => subscribeSessionChange(() => {
    invalidateSession();
    onCloseRef.current();
  }), [invalidateSession]);

  useLayoutEffect(() => {
    invalidateSession();
    setData([]);
    setModifiedIds(new Set());
    setMutation(null);
    setLoading(false);
    setLoadError(false);
    setSearchKeyword('');
    setSearchResults([]);
    setSearching(false);
    setShowSearch(false);
    if (open && customerId) {
      // 对象身份代表本次打开；关闭后重开同一客户也必须是新会话。
      const session = { customerId, revision: getSessionRevision() };
      sessionRef.current = session;
      void fetchPrices(session);
    }
    return invalidateSession;
  }, [open, customerId, fetchPrices, invalidateSession]);

  const handleClose = () => {
    if (!renderedSession || !isCurrent(renderedSession)) return;
    // 遮罩、键盘、关闭图标和取消按钮共用同步失效入口。
    invalidateSession();
    onClose();
  };

  const canEdit = () => {
    const session = renderedSession;
    return session !== null && isCurrent(session) && readyRef.current && mutationRef.current === null;
  };

  const handleSearch = async () => {
    const session = renderedSession;
    if (!session || !canEdit() || !searchKeyword.trim()) return;
    setSearching(true);
    const outcome = await searchRequest.run(
      async () => {
        const res = await productService.searchProducts(searchKeyword, { silentError: true });
        if (!res.success) throw new Error('搜索商品失败');
        return res.data || [];
      },
      (products) => {
        if (!isCurrent(session)) return;
        const existingIds = new Set(data.map(d => d.productId));
        setSearchResults(products.filter(product => !existingIds.has(product.id)));
        setShowSearch(true);
      },
      () => { if (isCurrent(session)) message.error('搜索商品失败'); },
    );
    if (outcome.isLatest && isCurrent(session)) setSearching(false);
  };

  const handleAddProduct = (product: Product) => {
    const session = renderedSession;
    if (!session || !canEdit() || data.some(item => item.productId === product.id)) return;
    searchRequest.invalidate();
    setSearching(false);
    const newPrice: CustomerPrice = {
      customerId: session.customerId,
      productId: product.id,
      price: product.salePrice ?? product.price,
      product,
      isNew: true,
    };
    setData(current => current.some(item => item.productId === product.id) ? current : [newPrice, ...current]);
    setSearchResults(current => current.filter(item => item.id !== product.id));
    setModifiedIds(prev => new Set(prev).add(product.id));
  };

  const handlePriceChange = (productId: number, price: number) => {
    if (!canEdit()) return;
    setData(current => current.map(item => item.productId === productId ? { ...item, price } : item));
    setModifiedIds(prev => new Set(prev).add(productId));
  };

  const handleRemarkChange = (productId: number, remark: string) => {
    if (!canEdit()) return;
    setData(current => current.map(item => item.productId === productId ? { ...item, remark } : item));
    setModifiedIds(prev => new Set(prev).add(productId));
  };

  const beginMutation = (kind: 'save' | 'delete') => {
    const session = renderedSession;
    if (!session || !canEdit()) return null;
    // 在第一次 await 和 React 更新前互斥，连续点击也只能发起一次写入。
    mutationRef.current = session;
    setMutation(kind);
    searchRequest.invalidate();
    setSearching(false);
    return session;
  };

  const endMutation = (session: PriceSession) => {
    if (!isCurrent(session) || mutationRef.current !== session) return;
    mutationRef.current = null;
    setMutation(null);
  };

  const handleDelete = async (record: CustomerPrice) => {
    const session = beginMutation('delete');
    if (!session) return;
    try {
      if (record.id) {
        const res = await customerPriceService.deleteCustomerPrice(record.id, { silentError: true });
        if (!isCurrent(session)) return;
        if (!res.success) throw new Error('删除失败');
        message.success('删除成功');
      }
      if (!isCurrent(session)) return;
      setData(current => current.filter(item => item.productId !== record.productId));
      setModifiedIds(prev => {
        const next = new Set(prev);
        next.delete(record.productId);
        return next;
      });
    } catch {
      if (isCurrent(session)) message.error('删除失败');
    } finally {
      endMutation(session);
    }
  };

  const handleSave = async () => {
    if (!customerId || !canEdit()) return;
    if (modifiedIds.size === 0) {
      message.info('没有需要保存的修改');
      return;
    }
    const pricesToSave: CustomerPriceSaveItem[] = data
      .filter(d => modifiedIds.has(d.productId))
      .map(d => ({ productId: d.productId, price: d.price, remark: d.remark }));
    if (pricesToSave.length === 0) {
      message.info('没有可提交的价格修改');
      return;
    }
    const session = beginMutation('save');
    if (!session) return;
    try {
      const res = await customerPriceService.saveCustomerPrices(session.customerId, pricesToSave, { silentError: true });
      if (!isCurrent(session)) return;
      if (!res.success) throw new Error('保存失败');
      message.success('保存成功');
      setModifiedIds(new Set());
      // 重读期间仍持锁，避免回填覆盖新草稿；失败保留已知数据并显示重试入口。
      await fetchPrices(session);
    } catch {
      if (isCurrent(session)) message.error('保存失败');
    } finally {
      endMutation(session);
    }
  };

  const columns: ColumnsType<CustomerPrice> = [
    {
      title: '商品编码',
      dataIndex: ['product', 'code'],
      width: 100,
    },
    {
      title: '商品名称',
      dataIndex: ['product', 'name'],
      width: 150,
      ellipsis: true,
    },
    {
      title: '规格',
      dataIndex: ['product', 'spec'],
      width: 100,
      render: (text) => text || '-',
    },
    {
      title: '单位',
      dataIndex: ['product', 'unit'],
      width: 60,
      render: (text) => text || '-',
    },
    {
      title: '默认售价',
      dataIndex: ['product', 'salePrice'],
      width: 100,
      align: 'right',
      render: (val) => <Text type="secondary">{Number(val).toFixed(2)}</Text>,
    },
    {
      title: '专属价格',
      dataIndex: 'price',
      width: 120,
      render: (val, record) => (
        <InputNumber
          disabled={disabled}
          value={val}
          min={0}
          precision={2}
          size="small"
          style={{ width: 100 }}
          onChange={(v) => handlePriceChange(record.productId, v ?? 0)}
        />
      ),
    },
    {
      title: '备注',
      dataIndex: 'remark',
      width: 120,
      render: (val, record) => (
        <Input
          disabled={disabled}
          value={val}
          size="small"
          placeholder="如：协议价"
          style={{ width: 100 }}
          onChange={(e) => handleRemarkChange(record.productId, e.target.value)}
        />
      ),
    },
    {
      title: '操作',
      width: 60,
      render: (_, record) => (
        <Popconfirm
          title="确定删除该专属价格？"
          disabled={disabled}
          onConfirm={() => handleDelete(record)}
          okText="确定"
          cancelText="取消"
        >
          <Button type="text" size="small" danger disabled={disabled}
            aria-label={`删除 ${record.product?.name || record.productId} 的专属价格`} icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ];

  const searchColumns: ColumnsType<Product> = [
    { title: '编码', dataIndex: 'code', width: 100 },
    { title: '名称', dataIndex: 'name', width: 150, ellipsis: true },
    { title: '规格', dataIndex: 'spec', width: 100, render: (t) => t || '-' },
    { title: '售价', dataIndex: 'salePrice', width: 80, align: 'right', render: (v) => Number(v).toFixed(2) },
    {
      title: '操作',
      width: 60,
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          icon={<PlusOutlined />}
          disabled={disabled}
          onClick={() => handleAddProduct(record)}
        >
          添加
        </Button>
      ),
    },
  ];

  return (
    <Drawer
      title={`${customerName} - 专属价格管理`}
      open={open}
      onClose={handleClose}
      width={900}
      destroyOnClose
      extra={
        <Space>
          <Button onClick={handleClose}>取消</Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            onClick={handleSave}
            loading={saving}
            disabled={disabled || modifiedIds.size === 0}
          >
            保存修改 {modifiedIds.size > 0 && `(${modifiedIds.size})`}
          </Button>
        </Space>
      }
    >
      {loadError && (
        <Alert
          type="error"
          showIcon
          message="客户专属价格加载失败，请重试"
          style={{ marginBottom: 16 }}
          action={<Button size="small" onClick={() => {
            const session = renderedSession;
            if (session && !mutationRef.current) void fetchPrices(session);
          }}>重试</Button>}
        />
      )}
      {/* 搜索添加商品 */}
      <div style={{ marginBottom: 16 }}>
        <Space>
          <Input
            disabled={disabled}
            placeholder="搜索商品编码/名称"
            value={searchKeyword}
            onChange={(e) => { if (canEdit()) setSearchKeyword(e.target.value); }}
            onPressEnter={handleSearch}
            style={{ width: 240 }}
            allowClear
          />
          <Button
            type="primary"
            icon={<SearchOutlined />}
            onClick={handleSearch}
            loading={searching}
            disabled={disabled}
          >
            搜索商品
          </Button>
        </Space>
      </div>

      {/* 搜索结果 */}
      {showSearch && searchResults.length > 0 && (
        <div style={{ marginBottom: 16, padding: 12, background: '#fafafa', borderRadius: 8 }}>
          <div style={{ marginBottom: 8, fontWeight: 500 }}>
            搜索结果 ({searchResults.length})
            <Button type="link" size="small" onClick={() => setShowSearch(false)}>
              收起
            </Button>
          </div>
          <Table
            columns={searchColumns}
            dataSource={searchResults}
            rowKey="id"
            size="small"
            pagination={false}
            scroll={{ y: 200 }}
          />
        </div>
      )}

      {/* 已设置的专属价格列表 */}
      <div style={{ marginBottom: 8, fontWeight: 500 }}>
        已设置的专属价格 ({data.length})
      </div>
      <Table
        columns={columns}
        dataSource={data}
        rowKey="productId"
        loading={loading}
        size="small"
        pagination={false}
        scroll={{ y: 400 }}
        rowClassName={(record) => modifiedIds.has(record.productId) ? 'ant-table-row-selected' : ''}
      />
    </Drawer>
  );
};

export default CustomerPriceDrawer;
