import { useWorkspaceUnsavedChanges } from '../../components/Layout/workspaceNavigation';
import React, { useState, useEffect, useRef } from 'react';
import { Alert, Card, Descriptions, Table, Tag, Button, Space, message, Popconfirm, Modal, Input, Select } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ArrowLeftOutlined, EditOutlined, FileDoneOutlined, CheckOutlined, CloseOutlined, PrinterOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { quoteService, type QuoteItem, type QuoteOrder } from '../../services/quotes';
import { useSettingsStore } from '../../stores/settingsStore';
import PrintTemplate from '../../components/PrintTemplate';
import { useUserStore } from '../../stores/userStore';
import { QUOTE_CANCEL_REASON_CONFIG, getQuoteCancelReasonText } from '@shared/constants/quote.ts';
import { mapQuoteForDisplay } from './quoteDisplay';
import './Quotes.css';

type QuoteErrorShape = {
  message?: string;
  response?: {
    data?: {
      message?: string;
    };
  };
};

const getQuoteErrorMessage = (error: unknown, fallbackMessage: string) => {
  if (typeof error === 'object' && error !== null) {
    const typedError = error as QuoteErrorShape;
    if (typedError.response?.data?.message) {
      return typedError.response.data.message;
    }
    if (typedError.message) {
      return typedError.message;
    }
  }

  return fallbackMessage;
};

const formatCurrency = (value?: number) => `¥${Number(value || 0).toFixed(2)}`;

const statusColorMap: Record<string, string> = {
  draft: 'default',
  sent: 'processing',
  accepted: 'success',
  rejected: 'error',
  expired: 'warning',
  cancelled: 'error',
  converted: 'cyan',
};

const statusTextMap: Record<string, string> = {
  draft: '草稿',
  sent: '已发送',
  accepted: '已接受',
  rejected: '已拒绝',
  expired: '已过期',
  cancelled: '已作废',
  converted: '已转单',
};

const cancelReasonOptions = Object.entries(QUOTE_CANCEL_REASON_CONFIG).map(([value, config]) => ({
  value,
  label: config.text,
}));

const QuoteDetail: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useUserStore();
  const canEditQuote = hasPermission('quotes:edit');
  const canConvertQuote = hasPermission('quotes:convert');
  const [loading, setLoading] = useState(false);
  const [quote, setQuote] = useState<QuoteOrder | null>(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  useWorkspaceUnsavedChanges(cancelDialogOpen);
  const { companyName, companyAddress, companyPhone, printFooter, printSettings } = useSettingsStore();

  const fetchQuote = async () => {
    setLoading(true);
    try {
      const res = await quoteService.getQuoteById(Number(id));
      if (!res.success || !res.data) {
        throw new Error(res.message || '获取报价单详情失败');
      }

      setQuote(mapQuoteForDisplay(res.data));
    } catch (error: unknown) {
      message.error(getQuoteErrorMessage(error, '获取报价单详情失败'));
      navigate('/quotes');
    } finally {
      setLoading(false);
    }
  };

  // 路由中的报价单号变化时才自动加载，保留手动状态更新后的刷新。
  const fetchQuoteRef = useRef(fetchQuote);
  useEffect(() => {
    fetchQuoteRef.current = fetchQuote;
  });
  useEffect(() => {
    void fetchQuoteRef.current();
  }, [id]);

  const handleStatusChange = async (newStatus: string, reasonCode?: string, reason?: string) => {
    if (!canEditQuote) {
      message.error('您没有编辑报价单的权限');
      return false;
    }
    try {
      const res = await quoteService.updateQuoteStatus(Number(id), newStatus, reasonCode, reason);
      if (res.success) {
        message.success(newStatus === 'cancelled' ? '作废成功' : '状态更新成功');
        await fetchQuote();
        return true;
      }
      message.error(res.message || '状态更新失败');
      return false;
    } catch (error: unknown) {
      message.error(getQuoteErrorMessage(error, '状态更新失败'));
      return false;
    }
  };

  const handleConvert = async () => {
    if (!canConvertQuote) {
      message.error('您没有转换报价单的权限');
      return;
    }
    try {
      const res = await quoteService.convertToSalesOrder(Number(id));
      if (!res.success || !res.data) {
        message.error(res.message || '转换失败');
        return;
      }
      message.success('已成功转换为销售单');
      navigate(`/sales/${res.data.salesOrder.id}`);
    } catch (error: unknown) {
      message.error(getQuoteErrorMessage(error, '转换失败'));
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const openCancelModal = () => {
    setCancelDialogOpen(true);
    let cancelReasonCode = '';
    let cancelReason = '';

    Modal.confirm({
      title: '确认作废',
      afterClose: () => setCancelDialogOpen(false),
      content: (
        <div>
          <p>作废后将不能继续转销售单，请填写作废原因。</p>
          <div style={{ marginBottom: 12 }}>
            <div style={{ marginBottom: 8 }}>原因分类</div>
            <Select
              style={{ width: '100%' }}
              placeholder="请选择作废原因分类"
              options={cancelReasonOptions}
              onChange={(value) => {
                cancelReasonCode = value;
              }}
            />
          </div>
          <Input.TextArea
            placeholder="请输入补充说明（其他为必填）"
            onChange={(event) => {
              cancelReason = event.target.value;
            }}
          />
        </div>
      ),
      okText: '确认作废',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        if (!cancelReasonCode) {
          message.error('请选择作废原因分类');
          throw new Error('请选择作废原因分类');
        }

        if (cancelReasonCode === 'other' && !cancelReason.trim()) {
          message.error('请输入补充说明');
          throw new Error('请输入补充说明');
        }

        const succeeded = await handleStatusChange('cancelled', cancelReasonCode, cancelReason);
        if (!succeeded) {
          throw new Error('作废失败');
        }
      },
    });
  };

  const columns: ColumnsType<QuoteItem> = [
    {
      title: '序号',
      key: 'index',
      width: 60,
      render: (_value: unknown, _record: QuoteItem, index: number) => index + 1,
    },
    {
      title: '商品编码',
      dataIndex: 'productCode',
      key: 'productCode',
      width: 120,
    },
    {
      title: '商品名称',
      dataIndex: 'productName',
      key: 'productName',
      width: 200,
    },
    {
      title: '商品规格',
      dataIndex: 'productSpec',
      key: 'productSpec',
      width: 120,
      render: (value?: string) => value || '-',
    },
    {
      title: '单位',
      dataIndex: 'unit',
      key: 'unit',
      width: 80,
    },
    {
      title: '单价',
      dataIndex: 'price',
      key: 'price',
      width: 120,
      align: 'right',
      render: (val: number) => formatCurrency(val),
    },
    {
      title: '数量',
      dataIndex: 'quantity',
      key: 'quantity',
      width: 100,
      align: 'right',
    },
    {
      title: '金额',
      dataIndex: 'amount',
      key: 'amount',
      width: 120,
      align: 'right',
      render: (val: number | undefined) => formatCurrency(val),
    },
    {
      title: '备注',
      dataIndex: 'remark',
      key: 'remark',
    },
  ];

  if (!quote) {
    return null;
  }

  const cancelReasonTypeText = quote.cancelReasonCode
    ? getQuoteCancelReasonText(quote.cancelReasonCode)
    : quote.cancelReason
      ? '历史原因'
      : '历史数据未记录';

  const isExpired = quote.validUntil && dayjs(quote.validUntil).isBefore(dayjs(), 'day');
  const linkedSalesOrderId = quote.convertedOrderId || quote.salesOrderId;

  return (
    <div className="quote-detail-page">
      <Card
        className="quote-detail-shell"
        loading={loading}
        title={
          <div className="quote-detail-heading">
            <Button className="quote-detail-back" type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/quotes')}>
              返回列表
            </Button>
            <div className="quote-detail-identity">
              <div className="quote-detail-title-row">
                <h1>报价单详情</h1>
                <Tag color={statusColorMap[quote.status]}>{statusTextMap[quote.status] || quote.status}</Tag>
              </div>
              <span className="quote-number">{quote.quoteNumber}</span>
            </div>
          </div>
        }
        extra={
          <Space className="quote-detail-actions" wrap>
            {quote.status === 'draft' && canEditQuote && (
              <>
                <Button
                  icon={<EditOutlined />}
                  onClick={() => navigate(`/quotes/edit/${quote.id}`)}
                >
                  编辑
                </Button>
                <Button
                  type="primary"
                  onClick={() => handleStatusChange('sent')}
                >
                  发送报价
                </Button>
                <Button danger icon={<CloseOutlined />} onClick={openCancelModal}>
                  作废
                </Button>
              </>
            )}
            {quote.status === 'sent' && canEditQuote && (
              <>
                <Popconfirm
                  title="确定客户已接受此报价？"
                  onConfirm={() => handleStatusChange('accepted')}
                >
                  <Button type="primary" icon={<CheckOutlined />}>
                    标记已接受
                  </Button>
                </Popconfirm>
                <Popconfirm
                  title="确定客户已拒绝此报价？"
                  onConfirm={() => handleStatusChange('rejected')}
                >
                  <Button danger icon={<CloseOutlined />}>
                    标记已拒绝
                  </Button>
                </Popconfirm>
                <Button danger icon={<CloseOutlined />} onClick={openCancelModal}>
                  作废
                </Button>
              </>
            )}
            {quote.status === 'accepted' && canEditQuote && (
              <Button danger icon={<CloseOutlined />} onClick={openCancelModal}>
                作废
              </Button>
            )}
            {canConvertQuote && (quote.status === 'sent' || quote.status === 'accepted') && (
              <Popconfirm
                title="确定要将此报价单转换为销售单吗？"
                onConfirm={handleConvert}
              >
                <Button type="primary" icon={<FileDoneOutlined />}>
                  转销售单
                </Button>
              </Popconfirm>
            )}
            <Button icon={<PrinterOutlined />} onClick={handlePrint}>
              打印
            </Button>
          </Space>
        }
      >
        {quote.status === 'cancelled' && (
          <Alert message="该报价单已作废" type="error" showIcon style={{ marginBottom: 24 }} />
        )}

        <section className="quote-detail-overview" aria-label="报价概览">
          <div className="quote-detail-overview-item refined-summary-stat" data-summary-tone="info">
            <span className="quote-overview-label refined-summary-label">报价金额</span>
            <strong className="quote-overview-value refined-summary-value"><small>¥</small>{Number(quote.totalAmount || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </div>
          <div className="quote-detail-overview-item refined-summary-stat" data-summary-tone="info">
            <span className="quote-overview-label refined-summary-label">商品种类</span>
            <strong className="quote-overview-value refined-summary-value">{quote.items.length}<small> 种</small></strong>
          </div>
          <div className="quote-detail-overview-item refined-summary-stat" data-summary-tone={isExpired ? 'danger' : 'neutral'}>
            <span className="quote-overview-label refined-summary-label">有效期至</span>
            <strong className={`quote-overview-value quote-overview-date${isExpired ? ' quote-expired' : ''}`}>
              {quote.validUntil ? dayjs(quote.validUntil).format('YYYY-MM-DD') : '未设置'}
            </strong>
            {isExpired && <span className="quote-overview-note quote-expired">已过期</span>}
          </div>
        </section>

        <section className="quote-detail-information" aria-label="报价信息">
          <h2>报价信息</h2>
          <Descriptions layout="vertical" column={{ xs: 1, sm: 2, lg: 3 }} colon={false} size="small">
            <Descriptions.Item label="客户名称">
              {quote.customerName || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="联系人">{quote.contactPerson || '-'}</Descriptions.Item>
            <Descriptions.Item label="联系电话">{quote.contactPhone || '-'}</Descriptions.Item>
            <Descriptions.Item label="联系地址" span="filled">{quote.customerAddress || '-'}</Descriptions.Item>
            <Descriptions.Item label="有效期至">
              <span className={isExpired ? 'quote-expired' : undefined}>
                {quote.validUntil ? dayjs(quote.validUntil).format('YYYY-MM-DD') : '-'}
                {isExpired && ' (已过期)'}
              </span>
            </Descriptions.Item>
            <Descriptions.Item label="创建时间">
              {dayjs(quote.createdAt).format('YYYY-MM-DD HH:mm')}
            </Descriptions.Item>
            <Descriptions.Item label="创建人">{quote.creator?.realName || quote.creator?.username || '-'}</Descriptions.Item>
            {quote.status === 'cancelled' && (
              <Descriptions.Item label="作废原因分类" span="filled">
                {cancelReasonTypeText}
              </Descriptions.Item>
            )}
            {quote.status === 'cancelled' && (quote.cancelReason || !quote.cancelReasonCode) && (
              <Descriptions.Item label="补充说明" span="filled">
                {quote.cancelReason || '历史数据未记录'}
              </Descriptions.Item>
            )}
            <Descriptions.Item label="备注" span="filled">{quote.remark || '-'}</Descriptions.Item>
            {linkedSalesOrderId && (
              <Descriptions.Item label="关联销售单" span="filled">
                <Button type="link" onClick={() => navigate(`/sales/${linkedSalesOrderId}`)}>
                  查看销售单
                </Button>
              </Descriptions.Item>
            )}
          </Descriptions>
        </section>

        <Card className="quote-detail-items" title="商品明细" size="small">
          <Table
            columns={columns}
            dataSource={quote.items}
            rowKey="id"
            pagination={false}
            size="small"
            scroll={{ x: 1020 }}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={7} align="right">
                    <strong>合计：</strong>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">
                    <strong className="quote-total-amount">
                      ¥{Number(quote.totalAmount || 0).toFixed(2)}
                    </strong>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={2}></Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
        </Card>
      </Card>

      {/* 打印模板 - 仅在打印时显示 */}
      <PrintTemplate
        orderType="quote"
        orderNo={quote.quoteNumber || quote.quoteNo}
        status={quote.status}
        createdAt={quote.createdAt}
        partnerName={quote.customerName || '-'}
        partnerContact={quote.contactPerson}
        partnerPhone={quote.contactPhone}
        partnerAddress={quote.customerAddress}
        validUntil={quote.validUntil}
        items={quote.items.map((item, index) => ({
          index: index + 1,
          code: item.productCode || '',
          name: item.productName || '',
          unit: item.unit || '',
          spec: item.productSpec || '',
          price: Number(item.price),
          quantity: item.quantity,
          amount: Number(item.amount),
          remark: item.remark,
        }))}
        totalAmount={Number(quote.totalAmount)}
        paidAmount={0}
        remark={quote.remark}
        creatorName={quote.creator?.realName || quote.creator?.username}
        companyName={companyName}
        companyAddress={companyAddress}
        companyPhone={companyPhone}
        printFooter={printSettings?.printFooterEnabled?.quote ? printFooter : undefined}
        printSettings={printSettings}
      />
    </div>
  );
};

export default QuoteDetail;
