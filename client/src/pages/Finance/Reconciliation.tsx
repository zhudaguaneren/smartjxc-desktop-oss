import React, { useState, useEffect, useCallback } from 'react';
import {
    Card, Table, Button, Space, Tag, Row, Col,
    message, Typography, Tabs, Alert,
    Tooltip
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    ReloadOutlined, CheckCircleOutlined, WarningOutlined,
    TeamOutlined, ShopOutlined, ExclamationCircleOutlined
} from '@ant-design/icons';
import {
    financeService,
    type ReconciliationCustomer,
    type ReconciliationCustomerSummary,
    type ReconciliationSupplier,
    type ReconciliationSupplierSummary,
} from '../../services/finances';
import { formatReconciliationMoney, normalizeReconciliationMoney } from './reconciliationMoney';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { subscribeSessionChange } from '../../lib/sessionBoundary';

const { Text } = Typography;

interface MetricCardProps {
    title: string;
    value: number | string;
    icon: React.ReactNode;
    tone: 'info' | 'success' | 'danger';
    attention?: boolean;
    prefix?: string;
    suffix?: string;
    precision?: number;
}

const MetricCard = ({ title, value, icon, tone, attention, prefix, suffix, precision = 0 }: MetricCardProps) => (
    <section className={`finance-check-metric refined-summary-stat${attention ? ' finance-check-metric-attention' : ''}`} data-summary-tone={tone} aria-label={title}>
        <div className="finance-check-metric-heading">
            <span className="refined-summary-label">{title}</span>
            <span className="finance-check-metric-icon refined-summary-icon" aria-hidden="true">{icon}</span>
        </div>
        <div className={`finance-check-metric-value${attention ? '' : ' refined-summary-value'}`}>
            {prefix}{typeof value === 'number' ? value.toFixed(precision) : value}<small>{suffix}</small>
        </div>
    </section>
);

const Reconciliation: React.FC = () => {
    const customerRequest = useLatestRequest();
    const supplierRequest = useLatestRequest();
    const [customerLoading, setCustomerLoading] = useState(false);
    const [supplierLoading, setSupplierLoading] = useState(false);
    const [customerData, setCustomerData] = useState<ReconciliationCustomer[]>([]);
    const [supplierData, setSupplierData] = useState<ReconciliationSupplier[]>([]);
    const [customerSummary, setCustomerSummary] = useState<ReconciliationCustomerSummary>({
        totalCustomers: 0,
        discrepancyCount: 0,
        totalDiscrepancy: 0
    });
    const [supplierSummary, setSupplierSummary] = useState<ReconciliationSupplierSummary>({
        totalSuppliers: 0,
        discrepancyCount: 0,
        totalDiscrepancy: 0
    });

    useEffect(() => subscribeSessionChange(() => {
        customerRequest.invalidate();
        supplierRequest.invalidate();
        setCustomerData([]);
        setSupplierData([]);
        setCustomerSummary({ totalCustomers: 0, discrepancyCount: 0, totalDiscrepancy: 0 });
        setSupplierSummary({ totalSuppliers: 0, discrepancyCount: 0, totalDiscrepancy: 0 });
        setCustomerLoading(false);
        setSupplierLoading(false);
    }), [customerRequest, supplierRequest]);

    const fetchCustomerData = useCallback(async () => {
        setCustomerLoading(true);
        const result = await customerRequest.run(
            () => financeService.getReconciliationCustomers(),
            res => {
                if (!res.success || !res.data) throw new Error('获取客户对账数据失败');
                setCustomerData(res.data.list);
                setCustomerSummary(res.data.summary);
            },
            () => { message.error('获取客户对账数据失败'); },
        );
        if (result.isLatest) setCustomerLoading(false);
    }, [customerRequest]);

    const fetchSupplierData = useCallback(async () => {
        setSupplierLoading(true);
        const result = await supplierRequest.run(
            () => financeService.getReconciliationSuppliers(),
            res => {
                if (!res.success || !res.data) throw new Error('获取供应商对账数据失败');
                setSupplierData(res.data.list);
                setSupplierSummary(res.data.summary);
            },
            () => { message.error('获取供应商对账数据失败'); },
        );
        if (result.isLatest) setSupplierLoading(false);
    }, [supplierRequest]);

    useEffect(() => {
        void fetchCustomerData();
        void fetchSupplierData();
    }, [fetchCustomerData, fetchSupplierData]);

    const customerColumns: ColumnsType<ReconciliationCustomer> = [
        {
            title: '客户信息',
            key: 'customer',
            width: 180,
            render: (_value: unknown, record) => (
                <div>
                    <Space>
                        <TeamOutlined style={{ color: '#1890ff' }} />
                        <Tooltip title={record.name}>
                            <Text strong>{record.shortName || record.name}</Text>
                        </Tooltip>
                    </Space>
                    {record.code && (
                        <div style={{ fontSize: 12, color: '#8c8c8c' }}>
                            编码: {record.code}
                        </div>
                    )}
                </div>
            )
        },
        {
            title: '销售总额',
            dataIndex: 'salesTotal',
            key: 'salesTotal',
            width: 120,
            align: 'right' as const,
            render: (val: number) => <Text>¥{val.toFixed(2)}</Text>
        },
        {
            title: '应收变动',
            dataIndex: 'receivableChange',
            key: 'receivableChange',
            width: 120,
            align: 'right' as const,
            render: (val: number) => (
                <Tooltip title="销售增加/退货减少的累计变动">
                    <Text type={val > 0 ? 'danger' : val < 0 ? 'success' : undefined}>
                        ¥{val.toFixed(2)}
                    </Text>
                </Tooltip>
            )
        },
        {
            title: '已收款(流水)',
            dataIndex: 'receiveFromLogs',
            key: 'receiveFromLogs',
            width: 120,
            align: 'right' as const,
            render: (val: number) => <Text type="success">¥{val.toFixed(2)}</Text>
        },
        {
            title: '已退给客户(流水)',
            dataIndex: 'refundFromLogs',
            key: 'refundFromLogs',
            width: 150,
            align: 'right' as const,
            render: (val: number | null | undefined) => <Text>¥{formatReconciliationMoney(val)}</Text>
        },
        {
            title: '理论余额',
            dataIndex: 'calculatedBalance',
            key: 'calculatedBalance',
            width: 120,
            align: 'right' as const,
            render: (val: number) => (
                <Tooltip title="应收变动 - 已收款 + 已退给客户">
                    <Text strong style={{ color: val > 0 ? '#cf1322' : '#52c41a' }}>
                        ¥{val.toFixed(2)}
                    </Text>
                </Tooltip>
            )
        },
        {
            title: '记录余额',
            dataIndex: 'recordedBalance',
            key: 'recordedBalance',
            width: 120,
            align: 'right' as const,
            render: (val: number) => (
                <Text style={{ color: val > 0 ? '#cf1322' : '#52c41a' }}>
                    ¥{val.toFixed(2)}
                </Text>
            )
        },
        {
            title: '差异',
            dataIndex: 'discrepancy',
            key: 'discrepancy',
            width: 120,
            align: 'right' as const,
            sorter: (a, b) => a.discrepancy - b.discrepancy,
            render: (val: number, record) => (
                record.hasDiscrepancy ? (
                    <Tag color="error" icon={<WarningOutlined />}>
                        ¥{val.toFixed(2)}
                    </Tag>
                ) : (
                    <Tag color="success" icon={<CheckCircleOutlined />}>
                        一致
                    </Tag>
                )
            )
        }
    ];

    const supplierColumns: ColumnsType<ReconciliationSupplier> = [
        {
            title: '供应商信息',
            key: 'supplier',
            width: 180,
            render: (_value: unknown, record) => (
                <div>
                    <Space>
                        <ShopOutlined style={{ color: '#722ed1' }} />
                        <Text strong>{record.name}</Text>
                    </Space>
                    {record.code && (
                        <div style={{ fontSize: 12, color: '#8c8c8c' }}>
                            编码: {record.code}
                        </div>
                    )}
                </div>
            )
        },
        {
            title: '采购总额',
            dataIndex: 'purchaseTotal',
            key: 'purchaseTotal',
            width: 120,
            align: 'right' as const,
            render: (val: number) => <Text>¥{val.toFixed(2)}</Text>
        },
        {
            title: '订单已付',
            dataIndex: 'paidFromOrders',
            key: 'paidFromOrders',
            width: 120,
            align: 'right' as const,
            render: (val: number | null | undefined) => (
                <Tooltip title="采购单已付按订单绑定净付款（付款减退款）归属到供应商">
                    <Text type="success">¥{formatReconciliationMoney(val)}</Text>
                </Tooltip>
            )
        },
        {
            title: '付款分配差额',
            dataIndex: 'orderPaymentAllocationDifference',
            key: 'orderPaymentAllocationDifference',
            width: 140,
            align: 'right' as const,
            render: (val: number | null | undefined, record) => (
                <Tooltip title={`采购单已付与全部订单绑定净付款（付款减退款）的差额；多供应商订单只归集到主供应商一次。异常付款引用 ¥${formatReconciliationMoney(record.invalidOrderPaymentReferenceAmount)} 单独计入差异`}>
                    <Text type={Math.abs(normalizeReconciliationMoney(val)) > 0.01 ? 'danger' : undefined}>
                        ¥{formatReconciliationMoney(val)}
                    </Text>
                </Tooltip>
            )
        },
        {
            title: '应付变动',
            dataIndex: 'payableChange',
            key: 'payableChange',
            width: 120,
            align: 'right' as const,
            render: (val: number) => (
                <Tooltip title="采购增加/退货减少的累计变动">
                    <Text type={val > 0 ? 'danger' : val < 0 ? 'success' : undefined}>
                        ¥{val.toFixed(2)}
                    </Text>
                </Tooltip>
            )
        },
        {
            title: '已付款(流水)',
            dataIndex: 'payFromLogs',
            key: 'payFromLogs',
            width: 120,
            align: 'right' as const,
            render: (val: number) => <Text type="success">¥{val.toFixed(2)}</Text>
        },
        {
            title: '已收供应商退款(流水)',
            dataIndex: 'refundFromLogs',
            key: 'refundFromLogs',
            width: 170,
            align: 'right' as const,
            render: (val: number | null | undefined) => <Text>¥{formatReconciliationMoney(val)}</Text>
        },
        {
            title: '理论余额',
            dataIndex: 'calculatedBalance',
            key: 'calculatedBalance',
            width: 120,
            align: 'right' as const,
            render: (val: number) => (
                <Tooltip title="应付变动 - 已付款 + 已收供应商退款">
                    <Text strong style={{ color: val > 0 ? '#cf1322' : '#52c41a' }}>
                        ¥{val.toFixed(2)}
                    </Text>
                </Tooltip>
            )
        },
        {
            title: '记录余额',
            dataIndex: 'recordedBalance',
            key: 'recordedBalance',
            width: 120,
            align: 'right' as const,
            render: (val: number) => (
                <Text style={{ color: val > 0 ? '#cf1322' : '#52c41a' }}>
                    ¥{val.toFixed(2)}
                </Text>
            )
        },
        {
            title: '差异',
            dataIndex: 'discrepancy',
            key: 'discrepancy',
            width: 120,
            align: 'right' as const,
            sorter: (a, b) => a.discrepancy - b.discrepancy,
            render: (val: number, record) => (
                record.hasDiscrepancy ? (
                    <Tag color="error" icon={<WarningOutlined />}>
                        ¥{val.toFixed(2)}
                    </Tag>
                ) : (
                    <Tag color="success" icon={<CheckCircleOutlined />}>
                        一致
                    </Tag>
                )
            )
        }
    ];

    const tabItems = [
        {
            key: 'customers',
            label: (
                <span>
                    <TeamOutlined />
                    客户对账
                    {customerSummary.discrepancyCount > 0 && (
                        <Tag color="error" style={{ marginLeft: 8 }}>{customerSummary.discrepancyCount}</Tag>
                    )}
                </span>
            ),
            children: (
                <div>
                    <Row gutter={0} className="finance-check-summary">
                        <Col xs={24} md={8}>
                            <MetricCard
                                title="对账客户数"
                                tone="info"
                                value={customerSummary.totalCustomers}
                                suffix=" 个"
                                icon={<TeamOutlined />}
                            />
                        </Col>
                        <Col xs={24} md={8}>
                            <MetricCard
                                title="存在差异"
                                value={customerSummary.discrepancyCount}
                                tone={customerSummary.discrepancyCount > 0 ? 'danger' : 'success'}
                                suffix=" 个"
                                icon={<ExclamationCircleOutlined />}
                                attention={customerSummary.discrepancyCount > 0}
                            />
                        </Col>
                        <Col xs={24} md={8}>
                            <MetricCard
                                title="差异总额"
                                value={customerSummary.totalDiscrepancy}
                                tone={customerSummary.totalDiscrepancy > 0 ? 'danger' : 'success'}
                                prefix="¥"
                                precision={2}
                                icon={<WarningOutlined />}
                                attention={customerSummary.totalDiscrepancy > 0}
                            />
                        </Col>
                    </Row>

                    {customerSummary.discrepancyCount > 0 && (
                        <Alert
                            message="存在对账差异"
                            description="以下客户的记录余额与流水计算结果不一致，请检查是否有遗漏的交易记录或数据错误。"
                            type="warning"
                            showIcon
                            style={{ marginBottom: 16 }}
                        />
                    )}

                    <Card className="finance-check-table" styles={{ body: { padding: 0 } }}>
                        <Table
                            columns={customerColumns}
                            dataSource={customerData}
                            rowKey="id"
                            loading={customerLoading}
                            size="middle"
                            scroll={{ x: 1050 }}
                            pagination={{
                                showSizeChanger: true,
                                showTotal: (total) => `共 ${total} 个客户`
                            }}
                            rowClassName={(record) => record.hasDiscrepancy ? 'ant-table-row-warning' : ''}
                        />
                    </Card>
                </div>
            )
        },
        {
            key: 'suppliers',
            label: (
                <span>
                    <ShopOutlined />
                    供应商对账
                    {supplierSummary.discrepancyCount > 0 && (
                        <Tag color="error" style={{ marginLeft: 8 }}>{supplierSummary.discrepancyCount}</Tag>
                    )}
                </span>
            ),
            children: (
                <div>
                    <Row gutter={0} className="finance-check-summary">
                        <Col xs={24} md={8}>
                            <MetricCard
                                title="对账供应商数"
                                tone="info"
                                value={supplierSummary.totalSuppliers}
                                suffix=" 个"
                                icon={<ShopOutlined />}
                            />
                        </Col>
                        <Col xs={24} md={8}>
                            <MetricCard
                                title="存在差异"
                                value={supplierSummary.discrepancyCount}
                                tone={supplierSummary.discrepancyCount > 0 ? 'danger' : 'success'}
                                suffix=" 个"
                                icon={<ExclamationCircleOutlined />}
                                attention={supplierSummary.discrepancyCount > 0}
                            />
                        </Col>
                        <Col xs={24} md={8}>
                            <MetricCard
                                title="差异总额"
                                value={supplierSummary.totalDiscrepancy}
                                tone={supplierSummary.totalDiscrepancy > 0 ? 'danger' : 'success'}
                                prefix="¥"
                                precision={2}
                                icon={<WarningOutlined />}
                                attention={supplierSummary.totalDiscrepancy > 0}
                            />
                        </Col>
                    </Row>

                    {supplierSummary.discrepancyCount > 0 && (
                        <Alert
                            message="存在对账差异"
                            description="以下供应商的记录余额与流水计算结果不一致，请检查是否有遗漏的交易记录或数据错误。"
                            type="warning"
                            showIcon
                            style={{ marginBottom: 16 }}
                        />
                    )}

                    <Card className="finance-check-table" styles={{ body: { padding: 0 } }}>
                        <Table
                            columns={supplierColumns}
                            dataSource={supplierData}
                            rowKey="id"
                            loading={supplierLoading}
                            size="middle"
                            scroll={{ x: 1330 }}
                            pagination={{
                                showSizeChanger: true,
                                showTotal: (total) => `共 ${total} 个供应商`
                            }}
                            rowClassName={(record) => record.hasDiscrepancy ? 'ant-table-row-warning' : ''}
                        />
                    </Card>
                </div>
            )
        }
    ];

    return (
        <div className="finance-reconciliation">
            <header className="management-page-heading finance-page-heading">
                <div>
                    <h1>对账报告</h1>
                    <p>比对客户/供应商的记录余额与财务流水计算结果</p>
                </div>
                <Button
                    icon={<ReloadOutlined />}
                    onClick={() => { fetchCustomerData(); fetchSupplierData(); }}
                >
                    刷新数据
                </Button>
            </header>

            <Tabs className="finance-reconciliation-tabs" defaultActiveKey="customers" items={tabItems} />
        </div>
    );
};

export default Reconciliation;
