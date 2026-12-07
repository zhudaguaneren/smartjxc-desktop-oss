import { useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import { useWorkspacePageActive } from '../../components/Layout/workspaceActivity';
import PurchaseOrderEditor from './PurchaseOrderEditor';
import PurchaseReturnDialog from './PurchaseReturnDialog';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { usePaymentOrders } from '../Finance/usePaymentOrders';
import React, { useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react';
import { isAxiosError } from 'axios';
import { calculateReturnedLineAmount } from '../Sales/orderReturnAmounts';
import { getPurchasePaymentProgress, halfPaymentAmount } from './purchasePaymentProgress';
import type { PurchaseOrderDetailDto } from '@shared/contracts/order-read';
import { Card, Descriptions, Table, Tag, Button, Space, message, Tabs, Modal, InputNumber, Popconfirm, Typography, Row, Col, Statistic, Divider, Alert, Progress, Form, Input, Empty, Select } from 'antd';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeftOutlined, CheckCircleOutlined, CloseCircleOutlined, DollarOutlined, PrinterOutlined, RollbackOutlined, ExclamationCircleOutlined, HistoryOutlined, DeleteOutlined, EditOutlined, WarningOutlined } from '@ant-design/icons';
import {
  purchaseService,
  type PurchasePaymentInfo,
  type PurchaseItem as PurchaseServiceItem,
  type PurchaseOrder as PurchaseServiceOrder,
} from '../../services/purchases';
import { financeService, type FinanceLog } from '../../services/finances';
import { ordinaryPurchaseRecovery, type OrdinaryPurchaseRecoveryLease } from '../../services/ordinaryPurchaseRecovery';
import dayjs from 'dayjs';
import { useUserStore } from '../../stores/userStore';
import { getSessionScope, isSessionCurrent, type SessionScope } from '../../lib/sessionBoundary';
import { useSettingsStore } from '../../stores/settingsStore';
import PrintTemplate from '../../components/PrintTemplate';
import { triggerTodoRefresh } from '../../utils/todoEvents';
import { clientLogger } from '../../utils/logger';
import './PurchaseWorkspace.css';

const { Text } = Typography;
const { TextArea } = Input;

const statusConfig: Record<string, { text: string; color: string; icon: React.ReactNode }> = {
  draft: { text: '草稿', color: 'default', icon: <EditOutlined /> },
  completed: { text: '已完成', color: 'success', icon: <CheckCircleOutlined /> },
  cancelled: { text: '已取消', color: 'error', icon: <CloseCircleOutlined /> },
  partially_returned: { text: '部分退货', color: 'warning', icon: <RollbackOutlined /> },
  fully_returned: { text: '全部退货', color: 'error', icon: <RollbackOutlined /> }
};

interface PurchaseItem extends PurchaseServiceItem { product: NonNullable<PurchaseServiceItem['product']>; }
interface PurchaseOrder extends Omit<PurchaseServiceOrder, 'items' | 'returnedAmount' | 'effectiveAmount' | 'pendingAmount'>, Pick<PurchaseOrderDetailDto, 'returnedAmount' | 'effectiveAmount' | 'pendingAmount'> { items: PurchaseItem[]; }

const getReturnedQty = (item: { returnedQty?: number | null }) => Number(item.returnedQty || 0);

type OrdinaryDraftView = Readonly<{ order: PurchaseOrder; orderNo: string }>;
type OrdinaryDraftTarget = Readonly<{ view: OrdinaryDraftView; session: SessionScope }>;

const isOrdinaryDraft = (order: PurchaseOrder): boolean =>
  order.status === 'draft';

const hasUsableOrderNo = (order: PurchaseOrder): boolean =>
  typeof order.orderNo === 'string' && order.orderNo.trim() !== '' &&
  Array.from(order.orderNo).length <= 50;

const captureOrdinaryDraftLease = (target: OrdinaryDraftTarget): OrdinaryPurchaseRecoveryLease | null => {
  try {
    const lease = ordinaryPurchaseRecovery.read(target.session.userId);
    return lease?.order && lease.order.id === target.view.order.id && lease.order.orderNo === target.view.orderNo
      ? lease
      : null;
  } catch (error) {
    clientLogger.error('读取采购创建恢复记录失败:', error);
    return null;
  }
};

const clearOrdinaryDraftLease = (lease: OrdinaryPurchaseRecoveryLease) => {
  try {
    // 使用发送前捕获的完整租约。若记录已被替换，保留新记录。
    ordinaryPurchaseRecovery.clear(lease);
  } catch (error) {
    clientLogger.error('清理采购创建恢复记录失败:', error);
  }
};

const PurchaseDetail: React.FC = () => {
  const { id } = useParams();
  const purchaseId = Number(id);
  const navigate = useNavigate();
  const location = useLocation();
  const pageActive = useWorkspacePageActive();
  const [data, setData] = useState<PurchaseOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [payModalVisible, setPayModalVisible] = useState(false);
  const [payAmount, setPayAmount] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<string>();
  const [payRemark, setPayRemark] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);
  const [financeLogs, setFinanceLogs] = useState<FinanceLog[]>([]);
  const paymentSummary = usePaymentOrders<PurchasePaymentInfo>(purchaseId);
  const detailRequest = useLatestRequest(purchaseId);
  const logRequest = useLatestRequest(purchaseId);
  const [financePage, setFinancePage] = useState(1);
  const [financeTotal, setFinanceTotal] = useState(0);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const confirmingInbound = useRef(false);
  const ordinaryDraftView = useRef<OrdinaryDraftView | null>(null);
  const draftInboundTarget = useRef<OrdinaryDraftTarget | null>(null);
  useLayoutEffect(() => {
    if (!pageActive || !data || data.id !== purchaseId ||
        !isOrdinaryDraft(data) || !hasUsableOrderNo(data)) return;
    // 工作台会保留不活动的页面；重新进入或换路由也须重新确认目标。
    const view: OrdinaryDraftView = { order: data, orderNo: data.orderNo };
    ordinaryDraftView.current = view;
    return () => { ordinaryDraftView.current = null; };
  }, [data, location.key, pageActive, purchaseId]);
  const { hasPermission } = useUserStore();
  // 草稿修改沿用 purchases:create，作废与删除沿用 purchases:delete。
  const canCreate = hasPermission('purchases:create');
  const canDelete = hasPermission('purchases:delete');
  const canApprove = hasPermission('purchases:approve');
  const canPay = hasPermission('purchases:pay');
  const canReturn = hasPermission('purchases:return');
  const canViewFinance = hasPermission('finance:view') || canPay;
  const { companyName, companyAddress, companyPhone, printFooter, printSettings } = useSettingsStore();
  const _printRef = useRef<HTMLDivElement>(null);
  const [editTarget, setEditTarget] = useState<PurchaseOrder | null>(null);
  const [returnTarget, setReturnTarget] = useState<PurchaseOrder | null>(null);
  useWorkspaceUnsavedChanges(payModalVisible || editTarget !== null || returnTarget !== null || confirmLoading);
  useEffect(() => { setEditTarget(null); setReturnTarget(null); }, [purchaseId]);

  const handlePrint = () => {
    window.print();
  };

  const fetchPaymentSummary = () => paymentSummary.load(() => purchaseService.getPaymentSummary(purchaseId));
  const fetchData = async (accept?: (order: PurchaseOrder) => boolean) => {
    if (!purchaseId) return;
    setLoading(true);
    const result = await detailRequest.run(() => purchaseService.getPurchaseDetail(purchaseId), order => {
      const detail = order as PurchaseOrder;
      if (accept && !accept(detail)) return;
      setData(detail);
      if (canViewFinance) void fetchPaymentSummary();
    });
    if (result.isLatest) setLoading(false);
  };

  const fetchFinanceLogs = async (page = 1) => {
    if (!purchaseId || !hasPermission('finance:view')) return;
    setFinanceLoading(true);
    const result = await logRequest.run(() => financeService.getFinanceLogs({
      refType: 'purchase_order', refId: purchaseId, type: 'pay', page, pageSize: 10,
    }), res => {
      if (res.success && res.data) {
        setFinanceLogs(res.data.list); setFinanceTotal(res.data.total); setFinancePage(page);
      }
    }, () => { setFinanceLogs([]); });
    if (result.isLatest) setFinanceLoading(false);
  };

  // 单号或财务可见性变化时才重新加载，避免付款汇总状态更新触发重复请求。
  const detailLoadersRef = useRef({ fetchData, fetchFinanceLogs });
  useEffect(() => {
    detailLoadersRef.current = { fetchData, fetchFinanceLogs };
  });

  useEffect(() => {
    if (!id) {
      return;
    }

    void detailLoadersRef.current.fetchData();
    if (canViewFinance) {
      void detailLoadersRef.current.fetchFinanceLogs();
    }
  }, [id, canViewFinance]);

  const supplierPaymentInfos = paymentSummary.orders;

  const ensurePurchasePermission = (
    permission: 'purchases:create' | 'purchases:delete' | 'purchases:approve',
  ) => {
    if (useUserStore.getState().hasPermission(permission)) return true;
    message.warning('当前账号无权执行此操作');
    return false;
  };
  const handleEdit = () => {
    if (ensurePurchasePermission('purchases:create')) setEditTarget(data);
  };
  const handleDraftConfirmOpen = (open: boolean) => {
    const view = ordinaryDraftView.current;
    const session = getSessionScope();
    // 弹窗持有打开时的单据和会话，不能用后来刷新出的同主键订单替代。
    draftInboundTarget.current = open && view && session && useUserStore.getState().token
      ? { view, session }
      : null;
  };
  const isOrdinaryDraftCurrent = (target: OrdinaryDraftTarget) =>
    ordinaryDraftView.current === target.view &&
    isSessionCurrent(target.session) &&
    Boolean(useUserStore.getState().token);
  const canResolveDraftConfirm = (target: OrdinaryDraftTarget) =>
    isOrdinaryDraftCurrent(target) && useUserStore.getState().hasPermission('purchases:approve');
  const reconcileDraftConfirm = async (
    target: OrdinaryDraftTarget,
    lease: OrdinaryPurchaseRecoveryLease,
  ) => {
    if (!canResolveDraftConfirm(target)) return;
    // 未收到确认回执时只读取原单。详情更新前核对旧页面和旧会话。
    await fetchData(current => {
      if (!canResolveDraftConfirm(target) ||
          current.id !== target.view.order.id || current.orderNo !== target.view.orderNo) {
        return false;
      }
      if (current.status === 'completed') {
        clearOrdinaryDraftLease(lease);
        message.success('已核实原采购单已确认入库');
        triggerTodoRefresh();
      }
      return true;
    });
  };
  const handleConfirm = async (target: OrdinaryDraftTarget) => {
    const order = target.view.order;
    if (
      order.id !== purchaseId || confirmingInbound.current ||
      ordinaryDraftView.current !== target.view ||
      !ensurePurchasePermission('purchases:approve') ||
      !isOrdinaryDraftCurrent(target)
    ) return;
    if (order.items.some(i => i.price <= 0)) {
      message.error('存在价格为0的商品，无法确认入库');
      return;
    }
    const lease = captureOrdinaryDraftLease(target);
    confirmingInbound.current = true;
    setConfirmLoading(true);
    try {
      let confirmed = false;
      try {
        const response = await purchaseService.confirmPurchase(order.id, target.view.orderNo);
        confirmed = response.success === true;
      } catch (error) {
        const status = isAxiosError(error) ? error.response?.status : undefined;
        if (!lease || status === 404 || status === 409) throw error;
      }
      if (!confirmed) {
        if (lease) await reconcileDraftConfirm(target, lease);
        return;
      }
      if (!canResolveDraftConfirm(target)) return;
      if (lease) clearOrdinaryDraftLease(lease);
      message.success('入库成功');
      triggerTodoRefresh();
      void fetchData();
    } finally {
      confirmingInbound.current = false;
      setConfirmLoading(false);
    }
  };
  const handleDraftConfirm = () => {
    const target = draftInboundTarget.current;
    if (target) return handleConfirm(target);
  };
  const handleCancel = async () => {
    if (!ensurePurchasePermission('purchases:delete')) return;
    const res = await purchaseService.cancelPurchase(purchaseId);
    if (res.success) {
      message.success('已作废');
      void fetchData();
    }
  };
  const handleDelete = () => {
    if (!data || data.id !== purchaseId || data.status !== 'draft' ||
        !ensurePurchasePermission('purchases:delete')) return;
    const view = ordinaryDraftView.current;
    const session = getSessionScope();
    const target = view?.order === data && session ? { view, session } : null;
    if (!target || !isOrdinaryDraftCurrent(target)) return;
    Modal.confirm({
      title: '删除',
      content: `确定删除采购单 ${target.view.orderNo}？`,
      okType: 'danger',
      onOk: async () => {
        if (!ensurePurchasePermission('purchases:delete')) return;
        if (!isOrdinaryDraftCurrent(target)) return;
        const lease = captureOrdinaryDraftLease(target);
        try {
          const res = await purchaseService.deletePurchase(target.view.order.id, target.view.orderNo);
          if (res?.success !== true || !isOrdinaryDraftCurrent(target) ||
              !useUserStore.getState().hasPermission('purchases:delete')) return;
        } catch (error) {
          // 请求层提示 HTTP 或网络错误。缺少精确成功回执时保留租约。
          if (!isAxiosError(error)) clientLogger.error('删除采购单结果未确认:', error);
          return;
        }
        if (lease) clearOrdinaryDraftLease(lease);
        message.success('已删除');
        navigate('/purchase');
      },
    });
  };
  const handlePay = async () => {
    if (!paymentSummary.canSubmit() || currentSupplierPaymentInfo?.blocked) { message.warning('付款信息未就绪或需先对账'); return; }
    if (!payAmount || payAmount <= 0) {
      message.error('请输入金额');
      return;
    }
    if (!selectedSupplierId) {
      message.error('请选择供应商');
      return;
    }
    setConfirmLoading(true);
    try {
      const res = await financeService.makePayment({
        supplierId: selectedSupplierId,
        amount: payAmount,
        purchaseOrderId: purchaseId,
        paymentMethod,
        remark: payRemark || `采购单${data?.orderNo}付款`,
      });
      if (res.success) {
        message.success('付款成功');
        setPayModalVisible(false);
        setPayAmount(null);
        setPaymentMethod(undefined);
        setPayRemark('');
        setSelectedSupplierId(null);
        void fetchData();
        void fetchFinanceLogs();
      }
    } finally {
      setConfirmLoading(false);
    }
  };
  const paymentProgress = useMemo(() => data
    ? getPurchasePaymentProgress(data, paymentSummary.ready ? paymentSummary.orders : null)
    : { percent: 0, unpaid: 0, paid: 0, total: 0, returnedAmount: 0, canPay: false },
  [data, paymentSummary.ready, paymentSummary.orders]);
  const hasMultipleSuppliers = useMemo(() => { if (!data?.items) return false; return new Set(data.items.map(item => item.supplierId || data.supplierId)).size > 1; }, [data]);
  const currentSupplierPaymentInfo = useMemo(() => selectedSupplierId ? supplierPaymentInfos.find(info => info.supplierId === selectedSupplierId) : null, [selectedSupplierId, supplierPaymentInfos]);
  const currentSupplierPaymentTerms = currentSupplierPaymentInfo?.paymentTerms || 0;
  const paymentDueDate = useMemo(() => { if (!data || !currentSupplierPaymentTerms) return null; const baseDate = data.status === 'completed' ? dayjs(data.updatedAt) : dayjs(data.createdAt); return baseDate.add(currentSupplierPaymentTerms, 'day'); }, [data, currentSupplierPaymentTerms]);
  const isOverdue = useMemo(() => paymentDueDate ? dayjs().isAfter(paymentDueDate) : false, [paymentDueDate]);
  const daysRemaining = useMemo(() => paymentDueDate ? paymentDueDate.diff(dayjs(), 'day') : 0, [paymentDueDate]);
  const getPaymentTermsStatus = () => { if (!currentSupplierPaymentTerms) return { color: 'default' as const, text: '无账期限制', icon: null }; if (isOverdue) return { color: 'error' as const, text: `已超期${Math.abs(daysRemaining)}天`, icon: <WarningOutlined style={{ color: '#ff4d4f' }} /> }; if (daysRemaining <= 7) return { color: 'warning' as const, text: `剩余${daysRemaining}天`, icon: <ExclamationCircleOutlined style={{ color: '#faad14' }} /> }; return { color: 'success' as const, text: `剩余${daysRemaining}天`, icon: null }; };
  const currentSupplierUnpaid = useMemo(() => currentSupplierPaymentInfo ? currentSupplierPaymentInfo.pendingAmount : 0, [currentSupplierPaymentInfo]);
  const openPayModal = async () => {
    setSelectedSupplierId(null); setPayAmount(null); setPayModalVisible(true);
    const result = await fetchPaymentSummary();
    if (!result.isLatest || !result.result?.success) return;
    const infos = result.result.data || [];
    const info = infos.find(row => row.pendingAmount > 0 && !row.blocked) || infos[0];
    if (info) { setSelectedSupplierId(info.supplierId); setPayAmount(info.pendingAmount); }
  };

  // 计算退货汇总（必须在条件返回之前调用，遵守 Hooks 规则）
  const returnSummaryData = useMemo(() => {
    if (!data?.items) return { totalReturnedQty: 0, totalReturnedAmount: 0, hasReturned: false };
    let totalReturnedQty = 0;
    data.items.forEach(item => {
      const returnedQty = getReturnedQty(item);
      totalReturnedQty += returnedQty;
    });
    return { totalReturnedQty, totalReturnedAmount: data.returnedAmount, hasReturned: totalReturnedQty > 0 };
  }, [data]);

  if (loading) return <Card loading />;
  if (!data) return <Card><Empty description="采购单不存在" /></Card>;
  const statusInfo = statusConfig[data.status] || { text: '状态异常', color: 'default', icon: null };
  const ordinaryDraft = isOrdinaryDraft(data);
  const canConfirmDraft = ordinaryDraft && canApprove &&
    data.id === purchaseId && hasUsableOrderNo(data);



  return (
    <div className="purchase-detail-page">
      <header className="purchase-detail-header">
        <div className="purchase-detail-heading">
          <Button type="text" className="purchase-detail-back" icon={<ArrowLeftOutlined />} onClick={() => {
            if (location.state?.from) {
              navigate(location.state.from);
            } else {
              navigate('/purchase');
            }
          }}>返回</Button>
          <div className="purchase-detail-identity">
            <div className="purchase-detail-title-row"><h1>采购单详情</h1><Tag color={statusInfo.color} icon={statusInfo.icon}>{statusInfo.text}</Tag></div>
            <Text copyable className="purchase-detail-order-number">{data.orderNo}</Text>
          </div>
        </div>
        <Space wrap className="purchase-detail-actions">
        {data.status === 'draft' && (<>
          {canCreate && <Button icon={<EditOutlined />} onClick={handleEdit}>修改</Button>}
          {canConfirmDraft && (
            <Popconfirm
              title="确认将此草稿入库？"
              onOpenChange={handleDraftConfirmOpen}
              onConfirm={handleDraftConfirm}
              okButtonProps={{ loading: confirmLoading }}
            >
              <Button type="primary" icon={<CheckCircleOutlined />}>确认入库</Button>
            </Popconfirm>
          )}
          {canDelete && <>
            <Popconfirm title="确定作废？" onConfirm={handleCancel}><Button danger icon={<CloseCircleOutlined />}>作废</Button></Popconfirm>
            <Button danger icon={<DeleteOutlined />} disabled={ordinaryDraft && !hasUsableOrderNo(data)} onClick={handleDelete}>删除</Button>
          </>}
        </>)}
        {data.status !== 'cancelled' && paymentProgress.unpaid > 0 && canPay && <Button type="primary" icon={<DollarOutlined />} disabled={!paymentProgress.canPay} onClick={openPayModal}>记录付款</Button>}
        {(data.status === 'completed' || data.status === 'partially_returned') && canReturn && <Button danger ghost icon={<RollbackOutlined />} onClick={() => setReturnTarget(data)}>采购退货</Button>}
        <Button icon={<PrinterOutlined />} onClick={handlePrint}>打印</Button>
        </Space>
      </header>
      <div className="purchase-detail-notices">
      {data.status === 'draft' && (
        <Alert
          message="草稿状态，确认后入库"
          type="info"
          showIcon
          style={{ marginBottom: 24 }}
        />
      )}
      {data.status === 'cancelled' && <Alert message="已作废" type="error" showIcon style={{ marginBottom: 24 }} />}


      </div>
      <section className="purchase-detail-payment" aria-label="付款概览">
        <div className="purchase-detail-payment-item refined-summary-stat" data-summary-tone="info">
          <Statistic title={<span className="refined-summary-label">订单总额</span>} value={data.totalAmount} prefix="¥" precision={2} />
          {returnSummaryData.hasReturned && <Text type="secondary" className="purchase-detail-returned refined-summary-note">已退金额 ¥{returnSummaryData.totalReturnedAmount.toFixed(2)}</Text>}
        </div>
        <div className="purchase-detail-payment-item refined-summary-stat" data-summary-tone="success"><Statistic title={<span className="refined-summary-label">已付金额</span>} value={paymentProgress.paid} prefix="¥" precision={2} /></div>
        <div className={`purchase-detail-payment-item refined-summary-stat${paymentProgress.unpaid > 0 ? ' purchase-detail-payment-pending' : ''}`} data-summary-tone={paymentProgress.unpaid > 0 ? 'warning' : 'neutral'}><Statistic title={<span className="refined-summary-label">待付金额</span>} value={paymentProgress.unpaid} prefix="¥" precision={2} /></div>
        <div className="purchase-detail-payment-item purchase-detail-payment-progress refined-summary-stat" data-summary-tone="neutral"><span className="purchase-detail-payment-label refined-summary-label">付款进度</span><Progress percent={paymentProgress.percent} status={paymentProgress.percent >= 100 ? 'success' : 'active'} /></div>
      </section>
      {returnSummaryData.hasReturned && <Alert message={<Space wrap><RollbackOutlined />部分商品已退货：退货 {returnSummaryData.totalReturnedQty} 件，退货金额 ¥{returnSummaryData.totalReturnedAmount.toFixed(2)}</Space>} type="warning" showIcon style={{ marginBottom: 24 }} />}
      {hasMultipleSuppliers && <Alert message="多供应商采购" description={<Row gutter={[16, 12]}>{supplierPaymentInfos.map(info => <Col xs={24} md={12} xl={8} key={info.supplierId}><Card size="small"><Tag color="blue">{info.supplierName}</Tag><div>待付: ¥{info.pendingAmount.toFixed(2)}</div></Card></Col>)}</Row>} type="info" showIcon style={{ marginBottom: 24 }} />}
      <section className="purchase-detail-information" aria-labelledby="purchase-information-title">
        <h2 id="purchase-information-title">订单信息</h2>
        <Descriptions layout="vertical" column={{ xs: 1, sm: 2, lg: 3 }} size="small">
        <Descriptions.Item label="供应商">{data.snapshot_supplier_name ?? data.supplier?.name ?? '-'}</Descriptions.Item>
        <Descriptions.Item label="创建时间">{dayjs(data.createdAt).format('YYYY-MM-DD HH:mm:ss')}</Descriptions.Item>
        <Descriptions.Item label="联系人">{(data.snapshot_supplier_contact ?? data.supplier?.contact) || '-'}</Descriptions.Item>
        <Descriptions.Item label="联系电话">{(data.snapshot_supplier_phone ?? data.supplier?.phone) || '-'}</Descriptions.Item>
        <Descriptions.Item label="联系地址">{(data.snapshot_supplier_address ?? data.supplier?.address) || '-'}</Descriptions.Item>
        <Descriptions.Item label="制单人员">{data.creator?.realName || data.creator?.username || '-'}</Descriptions.Item>
        <Descriptions.Item label="备注" span="filled">{data.remark || '-'}</Descriptions.Item>
        </Descriptions>
      </section>
      <section className="purchase-detail-records" aria-label="采购明细与记录">
      <Tabs className="purchase-detail-tabs" defaultActiveKey="items" items={[
        {
          key: 'items', label: <span>商品明细<Tag style={{ marginLeft: 8 }}>{data.items?.length || 0}</Tag></span>, children: <Table columns={[
            { title: '序号', width: 60, render: (_value: unknown, _record: PurchaseItem, i: number) => i + 1 },
            { title: '商品编码', dataIndex: 'product', width: 120, render: (product: PurchaseItem['product'] | undefined, record: PurchaseItem) => record.snapshot_product_code ?? product?.code },
            { title: '商品名称', dataIndex: 'product', width: 240, render: (product: PurchaseItem['product'] | undefined, record: PurchaseItem) => record.snapshot_product_name ?? product?.name },
            { title: '供应商', width: 120, render: (_value: unknown, record: PurchaseItem) => <Tag color="blue">{record.supplier?.name || data?.supplier?.name || '-'}</Tag> },
            { title: '单位', dataIndex: 'product', width: 80, align: 'center', render: (product: PurchaseItem['product'] | undefined, record: PurchaseItem) => record.snapshot_product_unit ?? product?.unit },
            {
              title: '采购单价',
              dataIndex: 'price',
              width: 130,
              align: 'right',
              render: (v: number) => `¥${Number(v).toFixed(2)}`
            },
            { title: '数量', dataIndex: 'quantity', width: 80, align: 'center' },
            ...(returnSummaryData.hasReturned ? [{
              title: '已退', key: 'returnedQty', width: 70, align: 'center' as const, render: (_value: unknown, record: PurchaseItem) => {
                const returnedQty = getReturnedQty(record);
                return returnedQty > 0 ? <Text type="warning">{returnedQty}</Text> : <Text type="secondary">0</Text>;
              }
            }] : []),
            {
              title: '金额', dataIndex: 'amount', width: 160, align: 'right', render: (value: number, record: PurchaseItem) => {
                const returnedQty = getReturnedQty(record);
                const returnedAmount = calculateReturnedLineAmount(record, returnedQty);
                return (
                  <Space direction="vertical" size={0} align="end">
                    <Text strong>¥{Number(value).toFixed(2)}</Text>
                    {returnedAmount > 0 && <Text type="danger" style={{ fontSize: 'calc(12px * var(--app-font-scale, 1))' }}>已退: ¥{returnedAmount.toFixed(2)}</Text>}
                  </Space>
                );
              }
            }
          ]} dataSource={data.items} rowKey="id" pagination={false} size="middle" scroll={{ x: 1080 }} summary={() => {
            const totalQuantity = data.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
            return (
              <Table.Summary>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={6}><Text strong>合计</Text></Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="center"><Text strong>{totalQuantity}</Text></Table.Summary.Cell>
                  {returnSummaryData.hasReturned && <Table.Summary.Cell index={2} align="center"><Text type="warning">{returnSummaryData.totalReturnedQty}</Text></Table.Summary.Cell>}
                  <Table.Summary.Cell index={returnSummaryData.hasReturned ? 3 : 2} align="right">
                    <Space direction="vertical" size={0} align="end">
                      <Text strong type="danger">¥{Number(data.totalAmount).toFixed(2)}</Text>
                      {returnSummaryData.totalReturnedAmount > 0 && <Text type="warning" style={{ fontSize: 'calc(12px * var(--app-font-scale, 1))' }}>已退: ¥{returnSummaryData.totalReturnedAmount.toFixed(2)}</Text>}
                    </Space>
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            );
          }} />
        },
        { key: 'logs', label: <span><HistoryOutlined /> 付款记录<Tag style={{ marginLeft: 8 }}>{financeTotal}</Tag></span>, children: (financeTotal > 0 || financeLoading) ? <Table columns={[{ title: '时间', dataIndex: 'createdAt', width: 180, render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm:ss') }, { title: '类型', width: 100, render: () => <Tag color="blue">付款</Tag> }, { title: '金额', dataIndex: 'amount', width: 160, align: 'right', render: (v: number) => <Text type="warning">-¥{Number(v).toFixed(2)}</Text> }, { title: '备注', dataIndex: 'remark', ellipsis: true }, { title: '操作人', dataIndex: ['creator', 'name'], width: 100, render: (v: string) => v || '系统' }]} dataSource={financeLogs.filter(l => l.type === 'pay')} rowKey="id" loading={financeLoading} pagination={{ current: financePage, total: financeTotal, pageSize: 10, showSizeChanger: false, onChange: page => { void fetchFinanceLogs(page); } }} size="middle" scroll={{ x: 760 }} /> : <Empty description="暂无付款记录" /> },
      ]} />
      </section>
      <Modal title={<Space><DollarOutlined /><span>记录付款</span></Space>} open={payModalVisible} onCancel={() => { paymentSummary.reset(); setPayModalVisible(false); setPayAmount(null); setPayRemark(''); setSelectedSupplierId(null); }} onOk={handlePay} confirmLoading={confirmLoading} okButtonProps={{ disabled: !paymentSummary.ready || !currentSupplierPaymentInfo || currentSupplierPaymentInfo.blocked }} okText="确认付款">
        {paymentSummary.status === 'loading' && <Alert type="info" message="正在加载付款信息…" showIcon />}
        {paymentSummary.status === 'error' && <Alert type="error" message="付款信息加载失败，请关闭后重试" showIcon />}
        {currentSupplierPaymentInfo?.blocked && <Alert type="warning" message="该供应商账款存在异常，请先完成对账" showIcon />}
        <Form layout="vertical">
          {supplierPaymentInfos.length > 1 && <Form.Item label="选择供应商" required><Select value={selectedSupplierId} onChange={(v) => { setSelectedSupplierId(v); const info = supplierPaymentInfos.find(i => i.supplierId === v); if (info) setPayAmount(info.pendingAmount); }} placeholder="选择供应商">{supplierPaymentInfos.map(info => <Select.Option key={info.supplierId} value={info.supplierId}>{info.supplierName} (待付: ¥{info.pendingAmount.toFixed(2)})</Select.Option>)}</Select></Form.Item>}
          {selectedSupplierId && currentSupplierPaymentTerms > 0 && <Alert message={<Space>{getPaymentTermsStatus().icon}<span>账期: {currentSupplierPaymentTerms}天</span><Divider type="vertical" /><span>应付款日期: {paymentDueDate?.format('YYYY-MM-DD')}</span><Tag color={getPaymentTermsStatus().color}>{getPaymentTermsStatus().text}</Tag></Space>} type={isOverdue ? 'error' : (daysRemaining <= 7 ? 'warning' : 'info')} showIcon style={{ marginBottom: 16 }} />}
          <Row gutter={16}><Col span={12}><Form.Item label="应付金额"><Text strong style={{ fontSize: 'calc(18px * var(--app-font-scale, 1))', color: '#1890ff' }}>¥{currentSupplierPaymentInfo?.totalAmount.toFixed(2) || '0.00'}</Text></Form.Item></Col><Col span={12}><Form.Item label="已付金额"><Text style={{ fontSize: 'calc(16px * var(--app-font-scale, 1))', color: '#52c41a' }}>¥{currentSupplierPaymentInfo?.paidAmount.toFixed(2) || '0.00'}</Text></Form.Item></Col></Row>
          <Form.Item label="待付金额"><Text strong style={{ fontSize: 'calc(20px * var(--app-font-scale, 1))', color: '#cf1322' }}>¥{currentSupplierUnpaid.toFixed(2)}</Text></Form.Item>
          <Form.Item label="本次付款金额" required><InputNumber style={{ width: '100%' }} min={0.01} max={currentSupplierUnpaid} precision={2} value={payAmount} onChange={(v) => setPayAmount(v)} prefix="¥" placeholder="请输入付款金额" /></Form.Item>
          <Space style={{ marginBottom: 16 }}><Button size="small" onClick={() => setPayAmount(currentSupplierUnpaid)}>全部付清</Button><Button size="small" onClick={() => setPayAmount(halfPaymentAmount(currentSupplierUnpaid))}>付一半</Button></Space>
          <Form.Item label="付款方式"><Select value={paymentMethod} onChange={setPaymentMethod} placeholder="请选择付款方式" allowClear style={{ width: '100%' }}><Select.Option value="现金">现金</Select.Option><Select.Option value="银行转账">银行转账</Select.Option><Select.Option value="微信">微信</Select.Option><Select.Option value="支付宝">支付宝</Select.Option><Select.Option value="承兑汇票">承兑汇票</Select.Option><Select.Option value="其他">其他</Select.Option></Select></Form.Item>
          <Form.Item label="备注"><TextArea rows={2} value={payRemark} onChange={(e) => setPayRemark(e.target.value)} placeholder="付款备注（选填）" /></Form.Item>
        </Form>
      </Modal>
      {editTarget && <PurchaseOrderEditor key={purchaseId} order={editTarget} onClose={() => setEditTarget(null)} onSaved={() => { void fetchData(); }} />}
      {returnTarget && <PurchaseReturnDialog key={purchaseId} order={returnTarget} onClose={() => setReturnTarget(null)} onSaved={() => { void fetchData(); }} />}

      <PrintTemplate
        orderType="purchase"
        orderNo={data.orderNo}
        status={data.status}
        createdAt={data.createdAt}
        partnerName={data.snapshot_supplier_name ?? data.supplier?.name ?? '-'}
        partnerContact={data.snapshot_supplier_contact ?? data.supplier?.contact}
        partnerPhone={data.snapshot_supplier_phone ?? data.supplier?.phone}
        partnerAddress={data.snapshot_supplier_address ?? data.supplier?.address}
        items={data.items.map((item, index) => ({
          index: index + 1,
          code: item.snapshot_product_code ?? item.product?.code ?? '',
          name: item.snapshot_product_name ?? item.product?.name ?? '',
          spec: item.snapshot_product_spec ?? item.product?.spec ?? '',
          unit: item.snapshot_product_unit ?? item.product?.unit ?? '',
          price: Number(item.price),
          quantity: item.quantity,
          returnedQuantity: getReturnedQty(item),
          returnedAmount: calculateReturnedLineAmount(item, getReturnedQty(item)),
          amount: Number(item.amount),
          taxRate: item.taxRate
        }))}
        totalAmount={Number(data.totalAmount)}
        paidAmount={paymentProgress.paid}
        returnedAmount={paymentProgress.returnedAmount}
        outstandingAmount={paymentProgress.unpaid}
        creatorName={data.creator?.realName || data.creator?.username}
        remark={data.remark}
        companyName={companyName}
        companyAddress={companyAddress}
        companyPhone={companyPhone}
        printFooter={printSettings?.printFooterEnabled?.purchase ? printFooter : undefined}
        printSettings={printSettings}
      />
    </div>
  );
};

export default PurchaseDetail;
