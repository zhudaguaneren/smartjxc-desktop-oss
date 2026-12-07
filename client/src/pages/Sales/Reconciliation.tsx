import React, { useState, useEffect, useContext } from 'react';
import { Card, DatePicker, Select, Button, Table, Space, Typography, Row, Col, Statistic, Tag, message, Tabs, Empty } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { SearchOutlined, PrinterOutlined, ArrowLeftOutlined, FileTextOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import Decimal from 'decimal.js';
import {
    salesService,
    type SalesReconciliationPayload,
    type SalesReconciliationTransaction,
    type UnpaidOrdersSummary,
    type UnpaidSalesOrder,
} from '../../services/sales';
import { customerService, type Customer } from '../../services/customers';
import { useSettingsStore } from '../../stores/settingsStore';
import { ReconciliationPrint, UnpaidReconciliationPrint, type ReconciliationQuery } from './ReconciliationPrint';
import { salesReconciliationTypeLabels } from '../../utils/salesReconciliation';
import { clientLogger } from '../../utils/logger';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { WorkspacePageActiveContext } from '../../components/Layout/workspaceActivity';
import { subscribeSessionChange } from '../../lib/sessionBoundary';
import './SalesWorkspace.css';

const { RangePicker } = DatePicker;
const { Title, Text } = Typography;

type CustomerOption = { label: string; value: number };

const SalesReconciliation: React.FC = () => {
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState('reconciliation');
    const pageActive = useContext(WorkspacePageActiveContext);
    const requestScope = `${pageActive}:${activeTab}`;
    const reconciliationRequest = useLatestRequest(requestScope);
    const unpaidRequest = useLatestRequest(requestScope);

    const [loading, setLoading] = useState(false);
    const [customers, setCustomers] = useState<CustomerOption[]>([]);
    const [customerId, setCustomerId] = useState<number>();
    const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([
        dayjs().startOf('month'),
        dayjs().endOf('month')
    ]);

    const [data, setData] = useState<SalesReconciliationPayload | null>(null);
    const [querySnapshot, setQuerySnapshot] = useState<ReconciliationQuery | null>(null);
    const { companyName, companyAddress, companyPhone, printSettings } = useSettingsStore();
    const printCompany = { companyName, companyAddress, companyPhone, printSettings };

    // 未收款销售单状态
    const [unpaidLoading, setUnpaidLoading] = useState(false);
    const [unpaidCustomerId, setUnpaidCustomerId] = useState<number>();
    const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>('outstanding');
    const [unpaidOrders, setUnpaidOrders] = useState<UnpaidSalesOrder[]>([]);
    const [unpaidSummary, setUnpaidSummary] = useState<UnpaidOrdersSummary>({ totalCount: 0, totalAmount: 0, receivedAmount: 0, unpaidAmount: 0 });
    const [selectedRowKeys, setSelectedRowKeys] = useState<number[]>([]);

    // Load customers
    useEffect(() => {
        const loadCustomers = async () => {
            const res = await customerService.getAllCustomers();
            if (res.success && res.data) {
                setCustomers(res.data.map((customer: Customer) => ({ label: customer.shortName || customer.name, value: customer.id })));
            }
        };

        void loadCustomers();
    }, []);

    useEffect(() => {
        setLoading(false);
        setUnpaidLoading(false);
    }, [requestScope]);

    useEffect(() => subscribeSessionChange(() => {
        reconciliationRequest.invalidate();
        unpaidRequest.invalidate();
        setData(null);
        setQuerySnapshot(null);
        setUnpaidOrders([]);
        setUnpaidSummary({ totalCount: 0, totalAmount: 0, receivedAmount: 0, unpaidAmount: 0 });
        setSelectedRowKeys([]);
        setLoading(false);
        setUnpaidLoading(false);
    }), [reconciliationRequest, unpaidRequest]);

    const fetchData = async () => {
        if (!pageActive || activeTab !== 'reconciliation') return;
        if (!customerId) {
            message.warning('请先选择客户');
            return;
        }
        if (!dateRange?.[0] || !dateRange[1]) {
            message.warning('请选择日期范围');
            return;
        }
        const query = { customerName: customers.find(c => c.value === customerId)?.label || '-', startDate: dateRange[0].format('YYYY-MM-DD'), endDate: dateRange[1].format('YYYY-MM-DD') };
        setData(null);
        setQuerySnapshot(null);
        setLoading(true);
        const result = await reconciliationRequest.run(
            () => salesService.getReconciliation({ customerId, startDate: query.startDate, endDate: query.endDate }),
            res => {
                if (!res.success || !res.data) throw new Error(res.message || '获取对账单失败');
                setData(res.data);
                setQuerySnapshot(query);
            },
            error => { clientLogger.error('获取对账单失败', error); message.error('获取对账单失败，请重试'); },
        );
        if (result.isLatest) setLoading(false);
    };

    // 查询开始即清除旧选择，失败时不能继续打印上次查询的账单。
    const fetchUnpaidOrders = async () => {
        if (!pageActive || activeTab !== 'unpaid') return;
        setUnpaidLoading(true);
        setUnpaidOrders([]);
        setSelectedRowKeys([]);
        setUnpaidSummary({ totalCount: 0, totalAmount: 0, receivedAmount: 0, unpaidAmount: 0 });
        const params = { paymentStatus: paymentStatusFilter, ...(unpaidCustomerId ? { customerId: unpaidCustomerId } : {}) };
        const result = await unpaidRequest.run(
            () => salesService.getUnpaidOrders(params),
            res => {
                if (!res.success || !res.data) throw new Error(res.message || '获取未收款销售单失败');
                setUnpaidOrders(res.data.list);
                setUnpaidSummary(res.data.summary);
            },
            error => { clientLogger.error('获取未收款销售单失败', error); message.error('获取未收款销售单失败，请重试'); },
        );
        if (result.isLatest) setUnpaidLoading(false);
    };

    useEffect(() => {
        if (activeTab === 'unpaid' && pageActive) void fetchUnpaidOrders();
        // 筛选条件由“查询”提交，仅在切回当前标签时自动加载。
    }, [activeTab, pageActive]);

    const handlePrint = () => {
        if (pageActive && activeTab === 'reconciliation' && data && querySnapshot && !loading) window.print();
    };

    const handlePrintUnpaid = () => {
        if (!pageActive || activeTab !== 'unpaid' || unpaidLoading) return;
        if (!unpaidOrders.some(order => selectedRowKeys.includes(order.id))) {
            message.warning('请先选择要打印的销售单');
            return;
        }
        window.print();
    };

    const columns: ColumnsType<SalesReconciliationTransaction> = [
        {
            title: '日期',
            dataIndex: 'date',
            key: 'date',
            width: 120,
            render: (text: string) => dayjs(text).format('YYYY-MM-DD')
        },
        {
            title: '类型',
            dataIndex: 'type',
            key: 'type',
            width: 100,
            render: (type: SalesReconciliationTransaction['type']) => <Tag>{salesReconciliationTypeLabels[type]}</Tag>
        },
        {
            title: '单号',
            dataIndex: 'documentNo',
            key: 'documentNo',
            width: 150,
        },
        {
            title: '摘要',
            dataIndex: 'remark',
            key: 'remark',
            ellipsis: true
        },
        {
            title: '应收增加 (借)',
            dataIndex: 'debit',
            key: 'debit',
            align: 'right' as const,
            render: (val: number) => val > 0 ? val.toFixed(2) : '-'
        },
        {
            title: '应收减少 (贷)',
            dataIndex: 'credit',
            key: 'credit',
            align: 'right' as const,
            render: (val: number) => val > 0 ? val.toFixed(2) : '-'
        },
        {
            title: '余额',
            dataIndex: 'balance',
            key: 'balance',
            align: 'right' as const,
            width: 120,
            render: (val: number) => (
                <Text strong style={{ color: val > 0 ? '#faad14' : val < 0 ? '#52c41a' : undefined }}>
                    {val.toFixed(2)}
                </Text>
            )
        }
    ];

    // 未收款销售单表格列
    const unpaidColumns: ColumnsType<UnpaidSalesOrder> = [
        {
            title: '销售单号',
            dataIndex: 'orderNo',
            key: 'orderNo',
            width: 160,
            render: (text: string, record) => (
                <Button type="link" onClick={() => navigate(`/sales/${record.id}`)} style={{ padding: 0 }}>
                    {text}
                </Button>
            )
        },
        {
            title: '客户名称',
            dataIndex: 'customerName',
            key: 'customerName',
            width: 150,
            ellipsis: true
        },
        {
            title: '订单金额',
            dataIndex: 'totalAmount',
            key: 'totalAmount',
            align: 'right' as const,
            width: 120,
            render: (val: number) => <Text>¥{val.toFixed(2)}</Text>
        },
        {
            title: '已收金额',
            dataIndex: 'receivedAmount',
            key: 'receivedAmount',
            align: 'right' as const,
            width: 120,
            render: (val: number) => <Text type="success">¥{val.toFixed(2)}</Text>
        },
        {
            title: '待收金额',
            dataIndex: 'unpaidAmount',
            key: 'unpaidAmount',
            align: 'right' as const,
            width: 120,
            render: (val: number) => <Text type="danger" strong>¥{val.toFixed(2)}</Text>
        },
        {
            title: '收款状态',
            dataIndex: 'paymentStatus',
            key: 'paymentStatus',
            width: 100,
            render: (status: string) => {
                if (status === 'unpaid') return <Tag color="default">未收款</Tag>;
                if (status === 'partial') return <Tag color="warning">部分收款</Tag>;
                return <Tag color="success">已收清</Tag>;
            }
        },
        {
            title: '创建时间',
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 120,
            render: (text: string) => dayjs(text).format('YYYY-MM-DD')
        }
    ];

    // 获取选中的销售单
    const selectedOrders = unpaidOrders.filter(o => selectedRowKeys.includes(o.id));
    const tabItems = [
        {
            key: 'reconciliation',
            label: <span><FileTextOutlined /> 账目明细</span>,
            children: (
                <>
                    <Card bordered={false} className="no-print sales-reconciliation-filters">
                        <Space className="sales-reconciliation-toolbar" wrap>
                            <Space>
                                <h2>销售对账单</h2>
                            </Space>
                            <Space className="sales-reconciliation-filter-controls" wrap>
                                <Select
                                    aria-label="选择对账客户"
                                    placeholder="选择客户"
                                    style={{ width: 250 }}
                                    options={customers}
                                    value={customerId}
                                    onChange={setCustomerId}
                                    showSearch
                                    optionFilterProp="label"
                                />
                                <RangePicker
                                    value={dateRange}
                                    onChange={(dates) => setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs])}
                                    allowClear={false}
                                />
                                <Button type="primary" icon={<SearchOutlined />} onClick={fetchData} loading={loading}>
                                    查询
                                </Button>
                                <Button icon={<PrinterOutlined />} onClick={handlePrint} disabled={!data || loading || !querySnapshot}>
                                    打印
                                </Button>
                            </Space>
                        </Space>
                    </Card>

                    {data ? (
                        <div className="print-content reconciliation-print-content sales-reconciliation-preview">

                            <div className="sales-reconciliation-snapshot">
                                <Title level={2}>销售对账单</Title>
                                <Text>
                                    客户：{querySnapshot?.customerName}
                                </Text>
                                <br />
                                <Text type="secondary">
                                    对账期间：{querySnapshot?.startDate} 至 {querySnapshot?.endDate}
                                </Text>
                            </div>

                            {data.basis === 'finance_logs' && <p>按已记录应收流水的发生日期对账；历史缺失流水不作推算补齐。</p>}
                            {data.hasDiscrepancy && <p role="alert">流水累计与客户当前余额存在差异，请核对历史记录。</p>}
                            <Row gutter={0} className="sales-reconciliation-summary">
                                <Col xs={24} sm={12} xl={6}>
                                    <Card className="refined-summary-stat" data-summary-tone="neutral" size="small" bordered={true}>
                                        <Statistic title={<span className="refined-summary-label">期初余额</span>} value={data.openingBalance} precision={2} prefix="¥" />
                                    </Card>
                                </Col>
                                <Col xs={24} sm={12} xl={6}>
                                    <Card className="refined-summary-stat" data-summary-tone="info" size="small" bordered={true}>
                                        <Statistic title={<span className="refined-summary-label">本期销售</span>} value={data.periodSalesTotal} precision={2} prefix="¥" valueStyle={{ color: '#1890ff' }} />
                                    </Card>
                                </Col>
                                <Col xs={24} sm={12} xl={6}>
                                    <Card className="refined-summary-stat" data-summary-tone="success" size="small" bordered={true}>
                                        <Statistic title={<span className="refined-summary-label">本期收款</span>} value={data.periodReceivedTotal} precision={2} prefix="¥" valueStyle={{ color: '#52c41a' }} />
                                    </Card>
                                </Col>
                                {([
                                    ['本期退货', data.periodReturnTotal ?? 0],
                                    ['本期退款', data.periodRefundTotal ?? 0],
                                    ['本期调整', data.periodAdjustmentTotal ?? 0],
                                ] as const).map(([title, amount]) => <Col key={title} xs={24} sm={12} xl={6}>
                                    <Card className="refined-summary-stat" data-summary-tone="neutral" size="small" bordered>
                                        <Statistic title={<span className="refined-summary-label">{title}</span>} value={amount} precision={2} prefix="¥" />
                                    </Card>
                                </Col>)}
                                <Col xs={24} sm={12} xl={6}>
                                    <Card className="refined-summary-stat" data-summary-tone="warning" size="small" bordered={true} style={{ background: 'var(--management-surface-bg, #fafafa)' }}>
                                        <Statistic title={<span className="refined-summary-label">期末余额</span>} value={data.closingBalance} precision={2} prefix="¥" valueStyle={{ color: '#faad14' }} />
                                    </Card>
                                </Col>
                            </Row>

                            <Table
                                columns={columns}
                                dataSource={data.transactions}
                                pagination={false}
                                rowKey={(row) => row.id ?? `${row.date}-${row.type}-${row.documentNo}`}
                                size="middle"
                                bordered
                                scroll={{ x: 'max-content' }}
                                summary={() => (
                                    <Table.Summary fixed>
                                        <Table.Summary.Row style={{ background: 'var(--management-surface-bg, #fafafa)', fontWeight: 'bold' }}>
                                            <Table.Summary.Cell index={0} colSpan={4} align="right">合计</Table.Summary.Cell>
                                            <Table.Summary.Cell index={1} align="right">{data.transactions.reduce((sum, row) => sum.plus(row.debit), new Decimal(0)).toFixed(2)}</Table.Summary.Cell>
                                            <Table.Summary.Cell index={2} align="right">{data.transactions.reduce((sum, row) => sum.plus(row.credit), new Decimal(0)).toFixed(2)}</Table.Summary.Cell>
                                            <Table.Summary.Cell index={3} align="right">{data.closingBalance.toFixed(2)}</Table.Summary.Cell>
                                        </Table.Summary.Row>
                                    </Table.Summary>
                                )}
                            />

                            <div className="sales-reconciliation-signatures">
                                <div>
                                    <Text>制单人：________________</Text>
                                </div>
                                <div>
                                    <Text>客户确认：________________</Text>
                                </div>
                                <div>
                                    <Text>日期：________________</Text>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="sales-reconciliation-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="请选择客户和日期范围进行查询" /></div>
                    )}
                </>
            )
        },
        {
            key: 'unpaid',
            label: <span><UnorderedListOutlined /> 未收款销售单</span>,
            children: (
                <>
                    <Card bordered={false} className="no-print sales-reconciliation-filters">
                        <Space className="sales-reconciliation-toolbar" wrap>
                            <Space>
                                <h2>未收款销售单</h2>
                            </Space>
                            <Space className="sales-reconciliation-filter-controls" wrap>
                                <Select
                                    aria-label="选择对账客户"
                                    placeholder="选择客户"
                                    style={{ width: 200 }}
                                    options={customers}
                                    value={unpaidCustomerId}
                                    onChange={setUnpaidCustomerId}
                                    showSearch
                                    optionFilterProp="label"
                                    allowClear
                                />
                                <Select
                                    aria-label="收款状态"
                                    placeholder="收款状态"
                                    style={{ width: 150 }}
                                    value={paymentStatusFilter}
                                    onChange={setPaymentStatusFilter}
                                    options={[
                                        { label: '全部未收清', value: 'outstanding' },
                                        { label: '未收款', value: 'unpaid' },
                                        { label: '部分收款', value: 'partial' },
                                        { label: '全部', value: 'all' }
                                    ]}
                                />
                                <Button type="primary" icon={<SearchOutlined />} onClick={fetchUnpaidOrders} loading={unpaidLoading}>
                                    查询
                                </Button>
                                <Button icon={<PrinterOutlined />} onClick={handlePrintUnpaid} disabled={selectedRowKeys.length === 0 || unpaidLoading}>
                                    打印对账单 ({selectedRowKeys.length})
                                </Button>
                            </Space>
                        </Space>
                    </Card>

                    <Row gutter={0} className="sales-reconciliation-summary">
                        <Col xs={24} sm={12} xl={6}>
                            <Card className="refined-summary-stat" data-summary-tone="info" size="small">
                                <Statistic title={<span className="refined-summary-label">订单数量</span>} value={unpaidSummary.totalCount} suffix="单" />
                            </Card>
                        </Col>
                        <Col xs={24} sm={12} xl={6}>
                            <Card className="refined-summary-stat" data-summary-tone="info" size="small">
                                <Statistic title={<span className="refined-summary-label">订单总额</span>} value={unpaidSummary.totalAmount} precision={2} prefix="¥" />
                            </Card>
                        </Col>
                        <Col xs={24} sm={12} xl={6}>
                            <Card className="refined-summary-stat" data-summary-tone="success" size="small">
                                <Statistic title={<span className="refined-summary-label">已收金额</span>} value={unpaidSummary.receivedAmount} precision={2} prefix="¥" valueStyle={{ color: '#52c41a' }} />
                            </Card>
                        </Col>
                        <Col xs={24} sm={12} xl={6}>
                            <Card className="refined-summary-stat" data-summary-tone="warning" size="small">
                                <Statistic title={<span className="refined-summary-label">待收金额</span>} value={unpaidSummary.unpaidAmount} precision={2} prefix="¥" valueStyle={{ color: '#ff4d4f' }} />
                            </Card>
                        </Col>
                    </Row>

                    <Card bordered={false} className="no-print sales-reconciliation-table">
                        <Table
                            columns={unpaidColumns}
                            dataSource={unpaidOrders}
                            rowKey="id"
                            loading={unpaidLoading}
                            size="middle"
                            scroll={{ x: 'max-content' }}
                            rowSelection={{
                                selectedRowKeys,
                                onChange: (keys) => setSelectedRowKeys(keys as number[]),
                            }}
                            pagination={{
                                showTotal: (total) => `共 ${total} 条`,
                                showSizeChanger: true,
                            }}
                        />
                    </Card>
                </>
            )
        }
    ];

    return (
        <div className="sales-reconciliation-page">
            <header className="management-page-heading sales-secondary-heading no-print">
                <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/sales')}>返回</Button>
                <div><h1>销售对账</h1><p>核对销售往来和收款记录，按客户生成对账单。</p></div>
            </header>
            <Tabs
                activeKey={activeTab}
                onChange={setActiveTab}
                items={tabItems}
                className="management-section-tabs no-print"
            />

            {/* 通过 Portal 渲染打印内容到 body */}
            {activeTab === 'reconciliation' && data && querySnapshot && <ReconciliationPrint data={data} query={querySnapshot} {...printCompany} />}
            {activeTab === 'unpaid' && selectedOrders.length > 0 && <UnpaidReconciliationPrint orders={selectedOrders} {...printCompany} />}
        </div>
    );
};

export default SalesReconciliation;
