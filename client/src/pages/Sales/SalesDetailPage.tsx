import { useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import React, { useEffect, useLayoutEffect, useState, useMemo, useContext, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { useWorkspacePageActive, WorkspacePageActiveContext } from '../../components/Layout/workspaceActivity';
import { Card, Descriptions, Tag, Button, Space, message, Modal, Popconfirm, Typography, Statistic, Alert, Progress, Empty, Tooltip } from 'antd';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  DollarOutlined,
  CarOutlined,
  PrinterOutlined,
  RollbackOutlined,
  EditOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { salesService } from '../../services/sales';
import { customerService } from '../../services/customers';
import { financeService, type FinanceLog } from '../../services/finances';
import dayjs from 'dayjs';
import Decimal from 'decimal.js';
import { useUserStore } from '../../stores/userStore';
import { getSessionScope, isSessionCurrent, type SessionScope } from '../../lib/sessionBoundary';
import { useSettingsStore } from '../../stores/settingsStore';
import PrintTemplate from '../../components/PrintTemplate';
import { triggerTodoRefresh } from '../../utils/todoEvents';
import { buildOrderReturnPayload, updateOrderReturnQuantity } from './orderReturnPayload';
import { calculateReturnedLineAmount, calculateReturnPreview, sumReturnAmounts } from './orderReturnAmounts';
import { SalesDetailNotices } from './SalesDetailNotices';
import { SalesDetailTabs } from './SalesDetailTabs';
import { SalesDetailModals } from './SalesDetailModals';
import { SalesOrderEditor } from './SalesOrderEditor';
import { clientLogger } from '../../utils/logger';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { RefinedWorkspace } from '../../components/Workspace/RefinedWorkspace';
import './SalesDetailPage.css';
import {
  canRecordSalesPayment,
  type InsufficientStockItem,
  type ReturnItem,
  type SalesOrder,
} from './salesDetailTypes';

const { Text } = Typography;
const statusConfig: Record<string, { text: string; color: string; icon: React.ReactNode }> = {
  draft: { text: '草稿', color: 'default', icon: <EditOutlined /> },
  in_progress: { text: '进行中', color: 'cyan', icon: <CarOutlined /> },
  completed: { text: '已完成', color: 'success', icon: <CheckCircleOutlined /> },
  cancelled: { text: '已取消', color: 'error', icon: <CloseCircleOutlined /> },
  partially_returned: { text: '部分退货', color: 'warning', icon: <RollbackOutlined /> },
  fully_returned: { text: '全部退货', color: 'error', icon: <RollbackOutlined /> }
};

type ErrorWithResponseMessage = {
  message?: string;
  response?: {
    data?: {
      message?: string;
    };
  };
};

const getErrorMessage = (error: unknown, fallbackMessage: string) => {
  if (typeof error === 'object' && error !== null) {
    const maybeError = error as ErrorWithResponseMessage;
    if (maybeError.response?.data?.message) {
      return maybeError.response.data.message;
    }
    if (maybeError.message) {
      return maybeError.message;
    }
  }

  return fallbackMessage;
};

type DraftConfirmView = Readonly<{
  order: SalesOrder;
  orderNo: string;
  locationKey: string;
  blockedByStock: boolean;
}>;
type DraftConfirmTarget = Readonly<{ view: DraftConfirmView; session: SessionScope }>;
const isOrdinarySalesDraft = (order: SalesOrder): boolean => order.status === 'draft';

const SalesDetail: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<SalesOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const detailRequest = useLatestRequest(id);
  const [receiveModalVisible, setReceiveModalVisible] = useState(false);
  const [receiveAmount, setReceiveAmount] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<string>();
  const [receiveRemark, setReceiveRemark] = useState('');
  const [financeLogs, setFinanceLogs] = useState<FinanceLog[]>([]);
  const [returnModalVisible, setReturnModalVisible] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [editingOrder, setEditingOrder] = useState<SalesOrder | null>(null);
  // 退货商品列表状态
  const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);
  const [customerPaymentTerms, setCustomerPaymentTerms] = useState<number>(0);
  const [printType, setPrintType] = useState<'sales' | 'delivery_note'>('sales');
  const pageActive = useContext(WorkspacePageActiveContext);
  const confirmationPageActive = useWorkspacePageActive();
  const mountedRef = useRef(false);
  const currentDraftView = useRef<DraftConfirmView | null>(null);
  const draftConfirmTarget = useRef<DraftConfirmTarget | null>(null);
  const draftConfirmFlight = useRef<DraftConfirmTarget | null>(null);
  const [confirmingDraft, setConfirmingDraft] = useState<DraftConfirmTarget | null>(null);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useWorkspaceUnsavedChanges(receiveModalVisible || returnModalVisible ||
    confirmLoading || confirmingDraft !== null);

  const { hasPermission } = useUserStore();
  const canApprove = hasPermission('sales:approve');
  // 与销售写路由一致：编辑使用创建权限，作废使用审批权限。
  const canEditDraft = hasPermission('sales:create');
  const canDelete = hasPermission('sales:delete');
  const canReceive = hasPermission('sales:receive');
  const canReturn = hasPermission('sales:return');
  const canViewFinance = hasPermission('finance:view') || canReceive;
  const { companyName, companyAddress, companyPhone, printFooter, printSettings } = useSettingsStore();

  const handlePrint = (type: 'sales' | 'delivery_note') => {
    if (!pageActive || !data || loading) return;
    if (data?.status === 'cancelled') {
      message.error('该单据已作废，禁止打印');
      return;
    }
    flushSync(() => setPrintType(type));
    window.print();
  };

  const fetchData = useCallback(async () => {
    if (!id) return;
    currentDraftView.current = null;
    setLoading(true);
    const outcome = await detailRequest.run(
      () => salesService.getSalesOrderDetail(Number(id)),
      order => {
        setData(order as SalesOrder);
        setLoadError(null);
        setLoading(false);
      },
      error => {
        setLoadError(getErrorMessage(error, '获取销售单详情失败，请重试'));
        setLoading(false);
        clientLogger.error('获取销售单详情失败:', error);
      },
    );
    if ('error' in outcome) throw outcome.error;
  }, [id, detailRequest]);

  const refreshData = useCallback(() => {
    // 当前请求的失败已显示在页面；后台刷新和卸载后的拒绝都在此接住。
    void fetchData().catch(() => {});
  }, [fetchData]);

  const fetchFinanceLogs = useCallback(async () => {
    try {
      const res = await financeService.getFinanceLogs({ refType: 'sales_order', refId: Number(id) });
      if (res.success && res.data) {
        const paymentLogs = res.data.list.filter((log) => log.type === 'receive');
        setFinanceLogs(paymentLogs);
      }
    } catch (error) {
      clientLogger.error('获取财务日志失败:', error);
    }
  }, [id]);

  const fetchCustomerPaymentTerms = async (customerId: number) => {
    try {
      const res = await customerService.getCustomerById(customerId);
      if (res.success && res.data) {
        setCustomerPaymentTerms(res.data.creditPeriod || 0);
      }
    } catch (error) {
      clientLogger.error('获取客户账期失败:', error);
    }
  };

  useEffect(() => {
    setData(null);
    setLoadError(null);
  }, [id]);

  useEffect(() => {
    if (id) {
      refreshData();
      if (canViewFinance) fetchFinanceLogs();
    }
  }, [id, canViewFinance, refreshData, fetchFinanceLogs]);

  useEffect(() => {
    if (data?.customerId) {
      fetchCustomerPaymentTerms(data.customerId);
    }
  }, [data?.customerId]);

  const handleOpenEdit = () => {
    if (!data) return;

    setEditingOrder(data);
  };

  const insufficientStockItems = useMemo<InsufficientStockItem[]>(() => {
    if (!data?.items) return [];
    return data.items.filter(item => {
      const stockQty = item.product?.stockQty || 0;
      return stockQty < item.quantity;
    }).map(item => ({
      ...item,
      name: item.snapshot_product_name || item.product.name,
      unit: item.snapshot_product_unit || item.product.unit,
      shortage: item.quantity - (item.product?.stockQty || 0)
    }));
  }, [data?.items]);

  const hasInsufficientStock = insufficientStockItems.length > 0;
  const shouldBlockDraftSubmitForStock =
    hasInsufficientStock && !data?.needSplitDelivery;

  const ordinaryDraft = data !== null && isOrdinarySalesDraft(data);
  const draftConfirmView = useMemo<DraftConfirmView | null>(() => {
    if (
      !confirmationPageActive || loading || loadError || !data ||
      data.id !== Number(id) || !Number.isSafeInteger(data.id) || data.id <= 0 || !ordinaryDraft ||
      typeof data.orderNo !== 'string' || !data.orderNo.trim() ||
      Array.from(data.orderNo).length > 50
    ) return null;
    return {
      order: data,
      orderNo: data.orderNo,
      locationKey: location.key,
      blockedByStock: shouldBlockDraftSubmitForStock,
    };
  }, [
    confirmationPageActive, data, id, loadError, loading, location.key,
    ordinaryDraft, shouldBlockDraftSubmitForStock,
  ]);
  useLayoutEffect(() => {
    currentDraftView.current = draftConfirmView;
    return () => { currentDraftView.current = null; };
  }, [draftConfirmView]);

  const isDraftConfirmCurrent = (target: DraftConfirmTarget) => {
    const { token, user, hasPermission: checkPermission } = useUserStore.getState();
    return currentDraftView.current === target.view && !target.view.blockedByStock &&
      isSessionCurrent(target.session) && Boolean(token) &&
      user?.id === target.session.userId && checkPermission('sales:approve');
  };

  const handleDraftConfirmOpen = (view: DraftConfirmView, open: boolean) => {
    if (!open) {
      if (draftConfirmTarget.current?.view === view) draftConfirmTarget.current = null;
      return;
    }
    const session = getSessionScope();
    const target = session ? { view, session } : null;
    // 弹窗绑定打开时的单据及会话；详情刷新、切页或重新登录后须重新确认。
    if (target && isDraftConfirmCurrent(target)) draftConfirmTarget.current = target;
  };

  const handleDraftConfirm = async (view: DraftConfirmView) => {
    const target = draftConfirmTarget.current;
    if (
      !target || target.view !== view || draftConfirmFlight.current ||
      !isDraftConfirmCurrent(target)
    ) return;

    draftConfirmFlight.current = target;
    setConfirmingDraft(target);
    const { order, orderNo } = view;
    try {
      const result = await salesService.confirmSalesOrder(
        order.id,
        { silentError: true, _sessionRevision: target.session.revision },
        orderNo,
      );
      if (!isDraftConfirmCurrent(target)) return;
      if (!result.success) throw new Error(result.message || '确认销售单失败');
      message.success(order.needSplitDelivery ? '销售单已确认，请按批创建送货单' : '销售单已确认出库');
      triggerTodoRefresh();
      refreshData();
    } catch (error) {
      if (!isDraftConfirmCurrent(target)) return;
      message.error(getErrorMessage(error, '销售确认结果未核实，请查看当前详情'));
      // 只刷新状态供用户核对；明确的下一次确认仍须重新打开弹窗。
      refreshData();
    } finally {
      draftConfirmFlight.current = null;
      if (mountedRef.current) setConfirmingDraft(null);
    }
  };

  const handleCancel = async () => {
    try {
      const res = await salesService.cancelSalesOrder(Number(id));
      if (res.success) { message.success('作废成功'); refreshData(); }
    } catch (_e) {
      message.error('作废失败，请稍后重试');
    }
  };

  const handleDelete = () => {
    Modal.confirm({
      title: '确认删除', content: '确定要删除该销售单吗？关联的销售明细也将被删除，此操作不可恢复。',
      okText: '确认', okType: 'danger', cancelText: '取消',
      onOk: async () => {
        try {
          const res = await salesService.deleteSalesOrder(Number(id));
          if (res.success) { message.success('删除成功'); navigate('/sales'); }
        } catch (error) { clientLogger.error('删除失败:', error); }
      }
    });
  };

  const handleReceive = async () => {
    if (!receiveAmount || receiveAmount <= 0) { message.error('请输入有效的收款金额'); return; }
    if (!data?.customerId) { message.error('销售单缺少客户信息'); return; }
    setConfirmLoading(true);
    try {
      const res = await financeService.receivePayment({
        customerId: data.customerId,
        amount: receiveAmount,
        salesOrderId: Number(id),
        paymentMethod,
        remark: receiveRemark || `销售单 ${data?.orderNo} 收款`
      });
      if (res.success) {
        message.success('收款成功');
        setReceiveModalVisible(false);
        setReceiveAmount(null);
        setPaymentMethod(undefined);
        setReceiveRemark('');
        refreshData();
        fetchFinanceLogs();
      }
    } finally { setConfirmLoading(false); }
  };

  const handleReturn = async () => {
    const itemsToReturn = buildOrderReturnPayload(returnItems);

    if (itemsToReturn.length === 0) {
      message.error('请选择要退货的商品并设置退货数量');
      return;
    }

    setConfirmLoading(true);
    try {
      const res = await salesService.returnSalesOrder(Number(id), {
        items: itemsToReturn,
        remark: `销售退货 - ${data?.orderNo}`
      });
      if (res.success) {
        message.success('退货成功');
        setReturnModalVisible(false);
        setReturnItems([]);
        refreshData();
      }
      else message.error(res.message || '退货失败');
    } catch (error: unknown) { message.error(getErrorMessage(error, '退货失败')); }
    finally { setConfirmLoading(false); }
  };

  // 初始化退货商品列表
  const initReturnItems = () => {
    if (data?.items) {
      setReturnItems(data.items.map(item => {
        const returnedQty = item.returnedQty || 0;
        const remainingQty = item.quantity - returnedQty; // 剩余可退数量
        return {
          itemId: item.id,
          productId: item.productId,
          name: item.snapshot_product_name || item.product.name,
          code: item.snapshot_product_code || item.product.code,
          unit: item.snapshot_product_unit || item.product.unit,
          price: Number(item.price),
          originalQty: item.quantity, // 原数量
          amount: Number(item.amount),
          returnedQty, // 已退数量
          maxQuantity: remainingQty, // 可退数量
          returnQuantity: remainingQty // 默认全部退货
        };
      }).filter(item => item.maxQuantity > 0)); // 过滤掉已全部退货的商品
    }
  };

  // 更新退货数量
  const updateReturnQty = (itemId: number, qty: number) => {
    setReturnItems(items => updateOrderReturnQuantity(items, itemId, qty));
  };

  // 计算退货汇总
  const returnSummary = useMemo(() => {
    const totalQty = returnItems.reduce((sum, item) => sum + item.returnQuantity, 0);
    const totalAmount = sumReturnAmounts(returnItems.map(calculateReturnPreview));
    return { totalQty, totalAmount };
  }, [returnItems]);

  const paymentProgress = useMemo(() => {
    if (!data) return { percent: 0, unpaid: 0, received: 0, total: 0, returned: 0 };
    const total = Number(data.totalAmount), received = Number(data.receivedAmount), returned = Number(data.returnedAmount) || 0;
    const effectiveTotal = total - returned; // 实际应收 = 订单金额 - 退货金额
    return { percent: effectiveTotal > 0 ? Math.round((received / effectiveTotal) * 100) : 0, unpaid: effectiveTotal - received, received, total, returned };
  }, [data]);
  const canRecordPayment = data
    ? canRecordSalesPayment(data.status, canReceive, paymentProgress.unpaid)
    : false;

  // 计算销售单退货汇总（用于判断是否显示已退列）
  const salesReturnSummary = useMemo(() => {
    if (!data?.items) return { totalReturnedQty: 0, totalReturnedAmount: 0, hasReturned: false };
    const totalReturnedQty = data.items.reduce((sum, item) => sum + Number(item.returnedQty || 0), 0);
    const totalReturnedAmount = sumReturnAmounts(data.items.map(item => calculateReturnedLineAmount(item, item.returnedQty)));
    return { totalReturnedQty, totalReturnedAmount, hasReturned: totalReturnedQty > 0 };
  }, [data]);

  if (loading) return <Card loading />;
  const loadErrorAlert = loadError ? <Alert
    type="error"
    showIcon
    message={loadError}
    description={data ? '下方保留上次成功加载的详情，可能不是最新状态。' : undefined}
    action={<Button onClick={refreshData}>重试加载</Button>}
    style={{ marginBottom: 16 }}
  /> : null;
  if (!data && loadErrorAlert) return <Card>{loadErrorAlert}</Card>;
  if (!data) return <Card><Empty description="销售单不存在" /></Card>;

  const statusInfo = statusConfig[data.status] || { text: '状态异常', color: 'default', icon: null };
  const draftConfirmationBusy = confirmingDraft !== null && confirmingDraft.view === draftConfirmView;
  // 已收金额已扣除实际退款；超出净应收的部分不作为负数欠款打印。
  const printOutstandingAmount = Decimal.max(
    0,
    new Decimal(data.totalAmount).minus(paymentProgress.returned).minus(data.receivedAmount),
  ).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();

  return (
    <div className="sales-detail-page">
      {loadErrorAlert}
      <header className="sales-detail-header">
        <div className="sales-detail-heading">
          <Button className="sales-detail-back" type="text" icon={<ArrowLeftOutlined />} onClick={() => {
            if (location.state?.from) {
              navigate(location.state.from);
            } else {
              navigate('/sales');
            }
          }}>返回</Button>
          <div className="sales-detail-identity">
            <div className="sales-detail-title-row">
              <h1>销售单详情</h1>
              <Tag color={statusInfo.color} icon={statusInfo.icon}>{ordinaryDraft ? '草稿' : statusInfo.text}</Tag>
              {data.needSplitDelivery && <Tag color="blue" icon={<CarOutlined />}>分批送货</Tag>}
            </div>
            <Text className="sales-detail-order-number" copyable>{data.orderNo}</Text>
          </div>
        </div>
        <Space className="sales-detail-actions" wrap size={8}>
          {data.status === 'draft' && (<>
            {canEditDraft && <Button icon={<EditOutlined />} onClick={handleOpenEdit}>修改</Button>}
            {canApprove && draftConfirmView && (
              <Tooltip title={shouldBlockDraftSubmitForStock ? '库存不足，请补货并刷新详情后重试' : ''}>
                <span>
                  <Popconfirm
                    key={`${draftConfirmView.locationKey}:${data.id}:${draftConfirmView.orderNo}`}
                    title={data.needSplitDelivery ? '确认此分批销售草稿？' : '确认此销售草稿并出库？'}
                    description={data.needSplitDelivery ? '确认时不会出库，实际送货时按本批数量扣减库存。' : '将按明细扣减库存并登记应收。'}
                    onOpenChange={(open) => handleDraftConfirmOpen(draftConfirmView, open)}
                    onConfirm={() => handleDraftConfirm(draftConfirmView)}
                    okText="确定确认"
                    okButtonProps={{ loading: draftConfirmationBusy }}
                  >
                    <Button
                      type="primary"
                      icon={<CheckCircleOutlined />}
                      loading={draftConfirmationBusy}
                      disabled={shouldBlockDraftSubmitForStock}
                    >
                      确认销售单
                    </Button>
                  </Popconfirm>
                </span>
              </Tooltip>
            )}
            {canApprove && <Popconfirm title="作废销售单" description="确定作废该销售单？" onConfirm={handleCancel}><Button danger icon={<CloseCircleOutlined />}>作废</Button></Popconfirm>}
            {canDelete && <Button danger icon={<DeleteOutlined />} onClick={handleDelete}>删除</Button>}
          </>)}
          {canRecordPayment && (<Button type="primary" icon={<DollarOutlined />} onClick={() => { setReceiveAmount(paymentProgress.unpaid); setReceiveModalVisible(true); }}>记录收款</Button>)}
          {(data.status === 'completed' || data.status === 'partially_returned') && canReturn && <Button danger ghost icon={<RollbackOutlined />} onClick={() => { initReturnItems(); setReturnModalVisible(true); }}>销售退货</Button>}
          {(data.status === 'completed' || data.status === 'partially_returned') && (
            <>
              <Button icon={<PrinterOutlined />} onClick={() => handlePrint('sales')}>打印销售单</Button>
              <Button icon={<CarOutlined />} onClick={() => handlePrint('delivery_note')}>打印送货单</Button>
            </>
          )}
        </Space>
      </header>
      <div className="sales-detail-notices">
        <SalesDetailNotices
          data={data}
          ordinaryDraft={ordinaryDraft}
          canApprove={canApprove}
          canConfirmDraft={draftConfirmView !== null}
          insufficientStockItems={insufficientStockItems}
        />
      </div>

      <section className="sales-detail-payment" aria-label="收款概览">
        <div className="sales-detail-payment-item refined-summary-stat" data-summary-tone="info">
          <Statistic title={<span className="refined-summary-label">订单金额</span>} value={data.totalAmount} prefix="¥" precision={2} />
          {paymentProgress.returned > 0 && <Text className="sales-detail-returned refined-summary-note" type="secondary">已退金额 ¥{paymentProgress.returned.toFixed(2)}</Text>}
        </div>
        <div className="sales-detail-payment-item refined-summary-stat" data-summary-tone="success">
          <Statistic title={<span className="refined-summary-label">已收金额</span>} value={data.receivedAmount} prefix="¥" precision={2} />
        </div>
        <div className={`sales-detail-payment-item refined-summary-stat${paymentProgress.unpaid > 0 ? ' sales-detail-payment-pending' : ''}`} data-summary-tone={paymentProgress.unpaid > 0 ? 'warning' : 'neutral'}>
          <Statistic title={<span className="refined-summary-label">待收金额</span>} value={paymentProgress.unpaid} prefix="¥" precision={2} />
        </div>
        <div className="sales-detail-payment-item sales-detail-payment-progress refined-summary-stat" data-summary-tone="neutral">
          <span className="sales-detail-payment-label refined-summary-label">收款进度</span>
          <Progress percent={paymentProgress.percent} status={paymentProgress.percent >= 100 ? 'success' : 'active'} />
        </div>
      </section>

      <section className="sales-detail-information" aria-labelledby="sales-detail-information-title">
        <h2 id="sales-detail-information-title">订单信息</h2>
        <Descriptions column={{ xs: 1, sm: 2, lg: 3 }} layout="vertical" size="small" colon={false}>
        <Descriptions.Item label="销售单号"><Text copyable>{data.orderNo}</Text></Descriptions.Item>
        <Descriptions.Item label="客户名称">
          <Tooltip title={data.snapshot_customer_name || data.customer?.name}>
            {data.snapshot_customer_short_name || data.customer?.shortName || data.snapshot_customer_name || data.customer?.name}
          </Tooltip>
        </Descriptions.Item>
        <Descriptions.Item label="创建时间">{dayjs(data.createdAt).format('YYYY-MM-DD HH:mm:ss')}</Descriptions.Item>
        <Descriptions.Item label="联系人">{data.snapshot_customer_contact || data.customer?.contact || '-'}</Descriptions.Item>
        <Descriptions.Item label="联系电话">{data.snapshot_customer_phone || data.customer?.phone || '-'}</Descriptions.Item>
        <Descriptions.Item label="收款方式">
          {(() => {
            const map: Record<string, string> = {
              corporate_transfer: '对公转账收款',
              private_account: '私人账户收款',
              qr_code: '扫码收款'
            };
            return data.paymentMethod ? (map[data.paymentMethod] || data.paymentMethod) : '-';
          })()}
        </Descriptions.Item>
        <Descriptions.Item label="制单人员">{data.creator?.realName || data.creator?.username || '-'}</Descriptions.Item>
        <Descriptions.Item label="备注" span="filled">{data.remark || '-'}</Descriptions.Item>
        </Descriptions>
      </section>

      <section className="sales-detail-records" aria-label="订单明细与记录">
      <SalesDetailTabs
        data={data}
        financeLogs={financeLogs}
        salesReturnSummary={salesReturnSummary}
        onCreateDelivery={() => navigate(`/deliveries/create?salesOrderId=${data.id}`)}
        onViewDeliveries={() => navigate(`/deliveries?salesOrderId=${data.id}`)}
      />
      </section>

      <SalesDetailModals
        data={data}
        receiveModalVisible={receiveModalVisible}
        receiveAmount={receiveAmount}
        paymentMethod={paymentMethod}
        receiveRemark={receiveRemark}
        customerPaymentTerms={customerPaymentTerms}
        paymentProgress={paymentProgress}
        returnModalVisible={returnModalVisible}
        returnItems={returnItems}
        returnSummary={returnSummary}
        confirmLoading={confirmLoading}
        onSetReceiveModalVisible={setReceiveModalVisible}
        onSetReceiveAmount={setReceiveAmount}
        onSetPaymentMethod={setPaymentMethod}
        onSetReceiveRemark={setReceiveRemark}
        onSetReturnModalVisible={setReturnModalVisible}
        onSetReturnItems={setReturnItems}
        onReceive={handleReceive}
        onReturn={handleReturn}
        onUpdateReturnQty={updateReturnQty}
      />

      {editingOrder && (
        <SalesOrderEditor
          key={editingOrder.id}
          order={editingOrder}
          onClose={() => setEditingOrder(null)}
          onSaved={() => { setEditingOrder(null); refreshData(); }}
        />
      )}

      <PrintTemplate
        orderType={printType}
        orderNo={data.orderNo}
        status={data.status}
        createdAt={data.createdAt}
        partnerName={data.snapshot_customer_name ?? data.customer?.name ?? '-'}
        partnerContact={data.snapshot_customer_contact ?? data.customer?.contact}
        partnerPhone={data.snapshot_customer_phone ?? data.customer?.phone}
        partnerAddress={data.snapshot_customer_address ?? data.customer?.address}
        items={data.items.map((item, index) => ({
          index: index + 1,
          code: item.snapshot_product_code ?? item.product?.code ?? '',
          name: item.snapshot_product_name ?? item.product?.name ?? '',
          spec: item.snapshot_product_spec ?? item.product?.spec ?? '',
          unit: item.snapshot_product_unit ?? item.product?.unit ?? '',
          price: Number(item.price),
          quantity: item.quantity,
          returnedQuantity: Number(item.returnedQty) || 0,
          returnedAmount: calculateReturnedLineAmount(item, item.returnedQty),
          amount: Number(item.amount),
          deliveryAddress: item.snapshot_address ? `${item.snapshot_branch_name ? `[${item.snapshot_branch_name}] ` : ''}${item.snapshot_address}${item.snapshot_contact_person ? ` (${item.snapshot_contact_person})` : ''}` : '-',
          remark: item.item_remark,
        }))}
        creatorName={data.creator?.realName || data.creator?.username}
        totalAmount={Number(data.totalAmount)}
        paidAmount={Number(data.receivedAmount)}
        returnedAmount={paymentProgress.returned}
        outstandingAmount={printOutstandingAmount}
        remark={data.remark}
        companyName={companyName}
        companyAddress={companyAddress}
        companyPhone={companyPhone}
        printFooter={(printType === 'delivery_note' ? printSettings?.printFooterEnabled?.delivery : printSettings?.printFooterEnabled?.sales) ? printFooter : undefined}
        printSettings={printSettings}
      />
    </div>
  );
};

const RefinedSalesDetail: React.FC = () => (
  <RefinedWorkspace className="sales-detail-workspace">
    <SalesDetail />
  </RefinedWorkspace>
);

export default RefinedSalesDetail;
