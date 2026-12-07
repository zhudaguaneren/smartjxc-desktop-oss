import { useOrderListActions } from '../../hooks/useOrderListActions';
import ProductPurchaseHistory from './ProductPurchaseHistory';
import { buildPurchaseListColumns } from './purchaseListColumns';
import { DefaultListViewActions } from '../../components/DefaultListViewActions';
import { getSessionScope, isSessionCurrent } from '../../lib/sessionBoundary';
import { resolveListInitialParams } from '../../lib/listPreferences';
import { useTablePreferences } from '../../hooks/useTablePreferences';
import { ManagementMetricCard as MetricCard, ManagementTable } from '../../components/Workspace/ManagementWorkspace';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Button, Space, Input, Select, Row, Col, DatePicker, Alert, App } from 'antd';
import type { MenuProps } from 'antd';
import dayjs from 'dayjs';
import {
  PlusOutlined,
  SearchOutlined,
  BarChartOutlined,
  ReloadOutlined,
  EyeOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  DollarOutlined,
  DeleteOutlined,
  ShoppingOutlined,
  PayCircleOutlined,
  BankOutlined,
  FieldTimeOutlined
} from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  purchaseService,
  type PurchaseOrder,
  type PurchaseSummaryStats,
} from '../../services/purchases';
import { supplierService, type Supplier } from '../../services/suppliers';
import { useUserStore } from '../../stores/userStore';
import { clientLogger } from '../../utils/logger';
import { PURCHASE_ORDER_STATUS_CONFIG } from '../../constants/order-status';
import './PurchaseWorkspace.css';

const { RangePicker } = DatePicker;

// 状态配置
const statusConfig = PURCHASE_ORDER_STATUS_CONFIG;

// 点击快捷项时再计算日期，工作区跨日或跨月后仍使用当前时间。
const datePresets = [
  { label: '今天', value: () => { const now = dayjs(); return [now.startOf('day'), now.endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '昨天', value: () => { const now = dayjs(); return [now.subtract(1, 'day').startOf('day'), now.subtract(1, 'day').endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '近7天', value: () => { const now = dayjs(); return [now.subtract(7, 'day').startOf('day'), now.endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '近30天', value: () => { const now = dayjs(); return [now.subtract(30, 'day').startOf('day'), now.endOf('day')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '本月', value: () => { const now = dayjs(); return [now.startOf('month'), now.endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
  { label: '上月', value: () => { const now = dayjs(); return [now.subtract(1, 'month').startOf('month'), now.subtract(1, 'month').endOf('month')] as [dayjs.Dayjs, dayjs.Dayjs]; } },
];

const PurchaseList: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { message } = App.useApp();
  const { hasPermission, isManager } = useUserStore();
  const canCreatePurchase = hasPermission('purchases:create');
  const canApprovePurchase = hasPermission('purchases:approve');
  const canDeletePurchase = hasPermission('purchases:delete');
  const canPayPurchase = hasPermission('purchases:pay');
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const listRequestRef = useRef(0);
  const [data, setData] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const { defaultPageSize, stickyHeader, rememberPageSize, defaultView, saveDefaultView } = useTablePreferences('purchase', 10);
  const initialParams = resolveListInitialParams(location.search, defaultView);
  const parsePositiveInt = (value: string | null, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  };
  const parseOptionalPositiveInt = (value: string | null) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
  };
  const parseQueryDate = (value: string | null) => {
    if (!value) return null;
    const parsed = dayjs(value);
    return parsed.isValid() ? parsed : null;
  };
  const [page, setPage] = useState(() => {
    return parsePositiveInt(initialParams.get('page'), 1);
  });
  const [pageSize, setPageSize] = useState(() => {
    const nextPageSize = parsePositiveInt(initialParams.get('pageSize'), defaultPageSize);
    return [10, 20, 50, 100].includes(nextPageSize) ? nextPageSize : defaultPageSize;
  });
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  // 筛选条件
  const [keyword, setKeyword] = useState(() => initialParams.get('keyword') || '');
  const [statusFilter, setStatusFilter] = useState<string | undefined>(() => {
    const initialStatus = initialParams.get('status');
    return initialStatus && statusConfig[initialStatus] ? initialStatus : undefined;
  });
  const [supplierFilter, setSupplierFilter] = useState<number | undefined>(() =>
    parseOptionalPositiveInt(initialParams.get('supplierId'))
  );
  const [createdAtSort, setCreatedAtSort] = useState<'ascend' | 'descend'>(() =>
    initialParams.get('sortOrder') === 'ascend' ? 'ascend' : 'descend'
  );
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(() => {
    const startDate = parseQueryDate(initialParams.get('startDate'));
    const endDate = parseQueryDate(initialParams.get('endDate'));
    return startDate && endDate ? [startDate, endDate] : null;
  });
  const detailBackPath = useMemo(() => {
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    params.set('sortField', 'createdAt');
    params.set('sortOrder', createdAtSort);
    if (keyword.trim()) params.set('keyword', keyword.trim());
    if (statusFilter) params.set('status', statusFilter);
    if (supplierFilter) params.set('supplierId', String(supplierFilter));
    if (dateRange && dateRange[0] && dateRange[1]) {
      params.set('startDate', dateRange[0].format('YYYY-MM-DD'));
      params.set('endDate', dateRange[1].format('YYYY-MM-DD'));
    }
    return `${location.pathname}?${params.toString()}`;
  }, [location.pathname, page, pageSize, keyword, statusFilter, supplierFilter, dateRange, createdAtSort]);
  const navigateToPurchaseDetail = useCallback((purchaseId: number) => {
    navigate(`/purchase/${purchaseId}`, { state: { from: detailBackPath } });
  }, [detailBackPath, navigate]);

  // 汇总统计
  const [summaryStats, setSummaryStats] = useState<PurchaseSummaryStats>({
    totalCount: 0,
    totalAmount: 0,
    paidAmount: 0,
    pendingAmount: 0
  });

  // 加载列表筛选所需的供应商
  useEffect(() => {
    supplierService.getAllSuppliers().then((res) => {
      if (res.success && res.data) {
        setSuppliers(res.data);
      }
    });
  }, []);

  // 获取采购单列表
  const fetchData = useCallback(async () => {
    const requestId = ++listRequestRef.current;
    setLoading(true);
    setListError(null);
    const failCurrentList = (errorMessage: string) => {
      setListError(errorMessage);
      setData([]);
      setTotal(0);
      setSummaryStats({ totalCount: 0, totalAmount: 0, paidAmount: 0, pendingAmount: 0 });
    };
    try {
      const params: {
        page: number;
        pageSize: number;
        keyword?: string;
        status?: string;
        supplierId?: number;
        startDate?: string;
        endDate?: string;
        sortField: 'createdAt';
        sortOrder: 'ascend' | 'descend';
      } = { page, pageSize, sortField: 'createdAt', sortOrder: createdAtSort };
      if (keyword) params.keyword = keyword;
      if (statusFilter) params.status = statusFilter;
      if (supplierFilter) params.supplierId = supplierFilter;
      if (dateRange && dateRange[0]) params.startDate = dateRange[0].format('YYYY-MM-DD');
      if (dateRange && dateRange[1]) params.endDate = dateRange[1].format('YYYY-MM-DD');

      const res = await purchaseService.getPurchases(params);
      // 仅当前筛选的最后一次请求能更新列表、统计、错误和加载状态。
      if (requestId !== listRequestRef.current) return;
      if (res.success && res.data) {
        setData(res.data.list);
        setTotal(res.data.total);

        // 计算汇总统计
        // 使用后端返回的汇总统计
        if (res.data.summaryStats) {
          setSummaryStats(res.data.summaryStats);
        } else {
          // Fallback: 仅计算当前页 (兼容旧接口)
          const list = res.data.list as PurchaseOrder[];
          setSummaryStats({
            totalCount: res.data.total,
            totalAmount: list.reduce((sum, item) => sum + Number(item.totalAmount), 0),
            paidAmount: list.reduce((sum, item) => sum + Number(item.paidAmount), 0),
            pendingAmount: list.reduce((sum, item) => sum + (Number(item.totalAmount) - Number(item.paidAmount)), 0)
          });
        }
      } else {
        failCurrentList(res.message || '获取采购单列表失败，请重试');
      }
    } catch (error) {
      if (requestId !== listRequestRef.current) return;
      clientLogger.error('获取采购单列表失败:', error);
      failCurrentList('获取采购单列表失败，请重试');
    } finally {
      if (requestId === listRequestRef.current) setLoading(false);
    }
  }, [page, pageSize, keyword, statusFilter, supplierFilter, dateRange, createdAtSort]);

  useEffect(() => {
    fetchData();
    // 筛选变更或卸载时使在途请求失效，包括 StrictMode 的清理重挂载。
    return () => {
      listRequestRef.current += 1;
    };
  }, [fetchData]);

  // 搜索处理
  const handleSearch = () => {
    if (page === 1) {
      fetchData();
    } else {
      setPage(1); // useEffect 会自动触发 fetchData
    }
  };

  // 重置筛选
  const handleReset = () => {
    setKeyword('');
    setStatusFilter(undefined);
    setSupplierFilter(undefined);
    setDateRange(null);
    setPage(1);
  };

  const { confirmOrder: handleConfirm, cancelOrder: handleCancel, deleteOrder: handleDelete,
    isLocked, isRunning, confirmationModal } = useOrderListActions({
    kind: 'purchase',
    confirm: (id, expectedOrderNo) => {
      if (typeof expectedOrderNo !== "string" || !expectedOrderNo.trim() || Array.from(expectedOrderNo).length > 50) {
        throw new Error("采购单号不可用，请刷新列表后重试");
      }
      return purchaseService.confirmPurchase(id, expectedOrderNo);
    },
    cancel: purchaseService.cancelPurchase,
    delete: purchaseService.deletePurchase,
    refresh: fetchData,
  });

  const handleInbound = useCallback((record: PurchaseOrder) => {
    if (!useUserStore.getState().hasPermission('purchases:approve')) return;
    const orderNo = record.orderNo;
    if (typeof orderNo !== 'string' || !orderNo.trim() || Array.from(orderNo).length > 50) {
      message.warning('采购单号不可用，请刷新列表后重试');
      return;
    }
    const session = getSessionScope();
    const canSubmit = () => {
      const state = useUserStore.getState();
      return isSessionCurrent(session) && Boolean(state.token) && state.hasPermission('purchases:approve');
    };
    if (canSubmit()) handleConfirm(record.id, { orderNo, canSubmit });
  }, [handleConfirm, message]);

  // 获取操作菜单
  const getActionMenuItems = useCallback((record: PurchaseOrder): NonNullable<MenuProps['items']> => {
    const items: NonNullable<MenuProps['items']> = [
      {
        key: 'view',
        label: '查看详情',
        icon: <EyeOutlined />,
        onClick: () => navigateToPurchaseDetail(record.id)
      }
    ];

    if (record.status === 'draft') {
      if (canApprovePurchase) {
        items.push({
          key: 'confirm',
          disabled: isLocked(record.id),
          label: '确认入库',
          icon: <CheckCircleOutlined />,
          onClick: () => handleInbound(record)
        });
      }

      if (canDeletePurchase || canApprovePurchase) {
        items.push({ type: 'divider' });
      }

      if (canDeletePurchase) {
        items.push({
          key: 'delete',
          disabled: isLocked(record.id),
          label: '删除',
          icon: <DeleteOutlined />,
          danger: true,
          onClick: () => handleDelete(record)
        });
      }

      if (canDeletePurchase) {
        items.push({
          key: 'cancel',
          disabled: isLocked(record.id),
          label: '作废',
          icon: <CloseCircleOutlined />,
          danger: true,
          onClick: () => handleCancel(record)
        });
      }
    }

    if (
      canPayPurchase &&
      record.status === 'completed' &&
      Number(record.totalAmount) > Number(record.paidAmount)
    ) {
      items.push({
        key: 'pay',
        label: '记录付款',
        icon: <DollarOutlined />,
        onClick: () => navigateToPurchaseDetail(record.id)
      });
    }

    return items;
  }, [canApprovePurchase, canDeletePurchase, canPayPurchase, handleCancel, handleInbound, handleDelete, isLocked, navigateToPurchaseDetail]);

  const columns = useMemo(() => buildPurchaseListColumns({
    getActionMenuItems, isLocked, isRunning, navigateToPurchaseDetail, statusFilter, createdAtSort,
  }), [getActionMenuItems, isLocked, isRunning, navigateToPurchaseDetail, statusFilter, createdAtSort]);

  return (
    <div className="management-workspace purchase-workspace">
      <header className="management-page-heading purchase-heading">
        <div><h1>采购管理</h1><p>查看采购单据，跟进入库与付款。</p></div>
        {canCreatePurchase && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/purchase/create')}>新增采购单</Button>}
      </header>

      {isManager() && (
        <Row gutter={0} className="management-metrics purchase-summary">
          <Col xs={12} lg={6}>
            <MetricCard
              title="采购单数量"
              value={summaryStats.totalCount}
              suffix=" 单"
              icon={<ShoppingOutlined />}
              tone="primary" note="当前筛选范围"
            />
          </Col>
          <Col xs={12} lg={6}>
            <MetricCard
              title="采购总额"
              value={summaryStats.totalAmount}
              prefix="¥"
              precision={2}
              icon={<PayCircleOutlined />}
              tone="primary" note="当前筛选范围"
            />
          </Col>
          <Col xs={12} lg={6}>
            <MetricCard
              title="已付金额"
              value={summaryStats.paidAmount}
              prefix="¥"
              precision={2}
              icon={<BankOutlined />}
              tone="teal" note="当前筛选范围"
            />
          </Col>
          <Col xs={12} lg={6}>
            <MetricCard
              title="待付金额"
              value={summaryStats.pendingAmount}
              prefix="¥"
              precision={2}
              icon={<FieldTimeOutlined />}
              tone="warning" note="当前筛选范围"
            />
          </Col>
        </Row>
      )}

      {listError && <Alert type="error" showIcon message={listError} action={<Button size="small" onClick={fetchData}>重试</Button>} />}

      <div className="purchase-register">
        <section className="management-filter-panel purchase-filters" aria-label="采购筛选与操作">
          <div className="management-filter-row">
            <Input className="management-keyword" aria-label="采购单号或供应商名称" placeholder="采购单号 / 供应商名称" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} onPressEnter={handleSearch} allowClear prefix={<SearchOutlined />} />
            <Select className="management-customer-filter" aria-label="选择供应商" placeholder="选择供应商" value={supplierFilter} onChange={(value) => { setSupplierFilter(value); setPage(1); }} options={suppliers.map(s => ({ label: s.name, value: s.id }))} allowClear showSearch optionFilterProp="label" />
            <Select className="management-status-filter" aria-label="采购状态" placeholder="全部状态" value={statusFilter} onChange={(value) => { setStatusFilter(value); setPage(1); }} options={Object.entries(statusConfig).map(([value, { text }]) => ({ label: text, value }))} allowClear />
            <RangePicker className="management-date-filter" placeholder={['开始日期', '结束日期']} value={dateRange} onChange={(dates) => { setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null); setPage(1); }} presets={datePresets} />
            <Button icon={<SearchOutlined />} onClick={handleSearch}>搜索</Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
            <DefaultListViewActions search={detailBackPath.split("?")[1] || ""} defaultView={defaultView} onSave={saveDefaultView} />
          </div>
          <div className="management-actions-row">
            <Space wrap size={8}>
              {hasPermission('purchases:report') && <Button icon={<BarChartOutlined />} onClick={() => navigate('/purchase/report')}>采购报表</Button>}
            </Space>
            <ProductPurchaseHistory />
          </div>
        </section>
        <ManagementTable heading="采购单据" count={total}
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          onChange={(_, filters, sorter, extra) => {
            if (extra.action === 'sort') {
              const activeSorter = Array.isArray(sorter) ? sorter[0] : sorter;
              setCreatedAtSort(activeSorter?.order === 'ascend' ? 'ascend' : 'descend');
              setPage(1);
              return;
            }
            if (extra.action !== 'filter') return;
            const rawStatus = filters.status;
            const nextStatus = Array.isArray(rawStatus) && rawStatus.length > 0 ? String(rawStatus[0]) : undefined;
            setStatusFilter(nextStatus);
            setPage(1);
          }}
          scroll={{ x: 1440 }}
          sticky={stickyHeader}
          pagination={{
            current: page,
            total,
            pageSize,
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (totalCount, range) => `第 ${range[0]}-${range[1]} 条，共 ${totalCount} 条`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPage);
              setPageSize(nextPageSize);
              rememberPageSize(nextPageSize);
            }
          }}
          rowClassName={(record) => (record.status === 'cancelled' ? 'ant-table-row-cancelled' : '')}
          locale={{ emptyText: '暂无采购单据' }}
        />
      </div>

      {confirmationModal}
    </div>
  );
};

export default PurchaseList;
