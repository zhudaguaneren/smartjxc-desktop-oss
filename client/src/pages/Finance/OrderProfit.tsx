import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Table, Card, Button, Input, DatePicker, message, Row, Col, Tag, Select, Statistic, Space } from 'antd';
import type { RangePickerProps } from 'antd/es/date-picker';
import {
    SearchOutlined,
    ReloadOutlined,
    DollarOutlined,
    RiseOutlined,
    FallOutlined,
    AccountBookOutlined,
    PieChartOutlined
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import LazyEChart from '../../components/LazyEChart';
import { financeService, type OrderProfit as OrderProfitItem, type UpdateExtraCostsPayload } from '../../services/finances';
import { customerService, type Customer } from '../../services/customers';
import dayjs, { type Dayjs } from 'dayjs';
import { useUserStore } from '../../stores/userStore';
import { clientLogger } from '../../utils/logger';
import OrderProfitDetailDrawer from './components/OrderProfitDetailDrawer';
import {
    buildOrderProfitSummary,
    getFinalGrossProfitValue,
    isOrderProfitFinal,
} from './orderProfitPresentation';

const { RangePicker } = DatePicker;

type DateRange = [Dayjs, Dayjs];
type CustomerOption = { label: string; value: string };
type OrderProfitQueryParams = NonNullable<Parameters<typeof financeService.getOrderProfits>[0]>;
type ExtraCostField = 'businessFee' | 'taxCost' | 'transportationCost';
type ChartBarValue = { value: number };

const buildExtraCostPayload = (
    field: ExtraCostField,
    value: number,
): UpdateExtraCostsPayload => {
    switch (field) {
        case 'businessFee':
            return { businessFee: value };
        case 'taxCost':
            return { taxCost: value };
        case 'transportationCost':
            return { transportationCost: value };
    }
};

const OrderProfit: React.FC = () => {
    const { hasPermission } = useUserStore();
    const canManageFinance = hasPermission('finance:manage');
    const [loading, setLoading] = useState(false);
    const [data, setData] = useState<OrderProfitItem[]>([]);
    const [detailDrawerVisible, setDetailDrawerVisible] = useState(false);
    const [detailOrderId, setDetailOrderId] = useState<number | null>(null);
    const [pagination, setPagination] = useState({
        current: 1,
        pageSize: 10,
        total: 0,
    });
    const [keyword, setKeyword] = useState('');
    const [dateRange, setDateRange] = useState<DateRange | null>(null);

    const [customers, setCustomers] = useState<Customer[]>([]);

    useEffect(() => {
        // Fetch customers for dropdown
        customerService.getAllCustomers().then((res) => {
            if (res.success && res.data) {
                setCustomers(res.data);
            }
        });
    }, []);

    const customerOptions = useMemo<CustomerOption[]>(
        () => customers.map((customer) => ({ label: customer.shortName || customer.name, value: customer.name })),
        [customers],
    );

    const fetchData = async (page = 1) => {
        setLoading(true);
        try {
            const params: OrderProfitQueryParams = {
                page,
                pageSize: pagination.pageSize,
            };
            if (keyword) {
                params.keyword = keyword;
            }

            if (dateRange) {
                params.startDate = dateRange[0].format('YYYY-MM-DD 00:00:00');
                params.endDate = dateRange[1].format('YYYY-MM-DD 23:59:59');
            }

            const res = await financeService.getOrderProfits(params);
            if (res.success && res.data) {
                const { list, total } = res.data;
                setData(list);
                setPagination((currentPagination) => ({
                    ...currentPagination,
                    current: page,
                    total,
                }));
            }
        } catch (_error) {
            clientLogger.error('Fetch profit data error:', _error);
            message.error('获取数据失败');
        } finally {
            setLoading(false);
        }
    };

    // 自动刷新只响应页容量变化，筛选输入继续由查询按钮提交。
    const fetchDataRef = useRef(fetchData);
    useEffect(() => {
        fetchDataRef.current = fetchData;
    });
    useEffect(() => {
        void fetchDataRef.current();
    }, [pagination.pageSize]);

    const commitCostChange = (id: number, field: ExtraCostField, previousValue: string, nextValue: string) => {
        if (!canManageFinance) {
            return;
        }

        if (nextValue === previousValue) {
            return;
        }

        const normalizedValue = nextValue.trim() === '' ? 0 : Number(nextValue);
        if (Number.isNaN(normalizedValue)) {
            message.error('请输入有效金额');
            return;
        }

        void handleUpdateCost(id, field, normalizedValue);
    };

    const handleUpdateCost = async (id: number, field: ExtraCostField, value: number) => {
        try {
            const res = await financeService.updateExtraCosts(id, buildExtraCostPayload(field, value));
            if (res.success) {
                message.success('更新成功');
                fetchData(pagination.current);
            }
        } catch (_error) {
            message.error('更新失败');
        }
    };

    const handleDateRangeChange: NonNullable<RangePickerProps['onChange']> = (dates) => {
        if (dates?.[0] && dates[1]) {
            setDateRange([dates[0], dates[1]]);
            return;
        }
        setDateRange(null);
    };

    const summary = useMemo(() => buildOrderProfitSummary(data), [data]);

    // Chart Configuration
    const chartOption = useMemo(() => {
        // Sort data by profit rate or just order by default
        const chartData = [...data].reverse(); // Show oldest first in chart if list is desc

        return {
            title: {
                text: '销售额 vs 已归集毛利润',
                left: 'center',
                textStyle: { fontSize: 14, color: '#666' }
            },
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'shadow' }
            },
            legend: {
                data: ['销售额', '已归集毛利润'],
                bottom: 0
            },
            grid: {
                left: '3%',
                right: '4%',
                bottom: '15%', // Increase bottom for rotated labels
                containLabel: true
            },
            xAxis: {
                type: 'category',
                data: chartData.map(item => `${dayjs(item.createdAt).format('MM-DD')}\n${item.customerName}`),
                axisLabel: {
                    interval: 0,
                    rotate: 0,
                    formatter: (value: string) => {
                        // Truncate if too long
                        return value.length > 8 ? value.substring(0, 8) + '..' : value;
                    },
                    fontSize: 10
                }
            },
            yAxis: {
                type: 'value',
                splitLine: {
                    lineStyle: {
                        type: 'dashed'
                    }
                }
            },
            series: [
                {
                    name: '销售额',
                    type: 'bar',
                    barGap: 0,
                    itemStyle: {
                        color: {
                            type: 'linear',
                            x: 0,
                            y: 0,
                            x2: 0,
                            y2: 1,
                            colorStops: [
                                { offset: 0, color: '#83bff6' },
                                { offset: 0.5, color: '#188df0' },
                                { offset: 1, color: '#188df0' }
                            ],
                            global: false
                        },
                        borderRadius: [4, 4, 0, 0]
                    },
                    data: chartData.map(item => parseFloat(item.salesAmount))
                },
                {
                    name: '已归集毛利润',
                    type: 'bar',
                    itemStyle: {
                        // Dynamic color based on value is handled in data item usually, but for simple series:
                        color: (params: ChartBarValue) => {
                            const val = params.value;
                            return val >= 0 ? '#52c41a' : '#ff4d4f';
                        },
                        borderRadius: [4, 4, 0, 0]
                    },
                    data: chartData.map((item) => getFinalGrossProfitValue(item))
                }
            ]
        };
    }, [data]);

    const columns: ColumnsType<OrderProfitItem> = [
        {
            title: '订单/客户',
            dataIndex: 'orderNo',
            key: 'orderNo',
            width: 180,
            render: (text, record) => (
                <div>
                    <div
                        style={{ fontWeight: 'bold', color: '#1890ff', cursor: 'pointer' }}
                        onClick={() => {
                            setDetailOrderId(record.id);
                            setDetailDrawerVisible(true);
                        }}
                    >
                        {text}
                    </div>
                    <div style={{ color: '#8c8c8c', fontSize: '12px' }}>{record.customerName}</div>
                    <div style={{ color: '#bfbfbf', fontSize: '12px' }}>{dayjs(record.createdAt).format('YYYY-MM-DD')}</div>
                </div>
            )
        },
        {
            title: '销售与成本',
            key: 'financials',
            align: 'right',
            width: 150,
            render: (_, record) => {
                const hasReturn = record.returnedAmount && parseFloat(record.returnedAmount) > 0;
                const costFinal = isOrderProfitFinal(record);
                return (
                    <div style={{ textAlign: 'right' }}>
                        <div><span style={{ color: '#8c8c8c' }}>销:</span> ¥{record.salesAmount}</div>
                        {hasReturn && (
                            <div style={{ fontSize: 11, color: '#faad14' }}>
                                (原{record.originalSalesAmount} 退{record.returnedAmount})
                            </div>
                        )}
                        <div>
                            <span style={{ color: '#bfbfbf' }}>本:</span>{' '}
                            {costFinal ? `¥${record.costAmount}` : <Tag color="warning">成本待归集</Tag>}
                        </div>
                    </div>
                );
            }
        },
        {
            title: '其他成本',
            key: 'extraCosts',
            width: 300,
            render: (_, record) => (
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                        <span style={{ fontSize: 11, color: '#8c8c8c', lineHeight: 1 }}>其他费用</span>
                        <Input
                            size="small"
                            key={`fee-${record.id}`}
                            defaultValue={record.businessFee}
                            prefix={<span style={{ fontSize: 10, color: '#faad14', fontWeight: 'bold' }}>¥</span>}
                            style={{ width: 90, borderRadius: 12, fontSize: 12 }}
                            disabled={!canManageFinance}
                            onBlur={(e) => {
                                commitCostChange(record.id, 'businessFee', record.businessFee, e.target.value);
                            }}
                            onPressEnter={(e: React.KeyboardEvent<HTMLInputElement>) => {
                                commitCostChange(record.id, 'businessFee', record.businessFee, e.currentTarget.value);
                                e.currentTarget.blur();
                            }}
                        />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                        <span style={{ fontSize: 11, color: '#8c8c8c', lineHeight: 1 }}>税金</span>
                        <Input
                            size="small"
                            key={`tax-${record.id}`}
                            defaultValue={record.taxCost}
                            prefix={<span style={{ fontSize: 10, color: '#cf1322', fontWeight: 'bold' }}>¥</span>}
                            style={{ width: 90, borderRadius: 12, fontSize: 12 }}
                            disabled={!canManageFinance}
                            onBlur={(e) => {
                                commitCostChange(record.id, 'taxCost', record.taxCost, e.target.value);
                            }}
                            onPressEnter={(e: React.KeyboardEvent<HTMLInputElement>) => {
                                commitCostChange(record.id, 'taxCost', record.taxCost, e.currentTarget.value);
                                e.currentTarget.blur();
                            }}
                        />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                        <span style={{ fontSize: 11, color: '#8c8c8c', lineHeight: 1 }}>运费</span>
                        <Input
                            size="small"
                            key={`trans-${record.id}`}
                            defaultValue={record.transportationCost}
                            prefix={<span style={{ fontSize: 10, color: '#13c2c2', fontWeight: 'bold' }}>¥</span>}
                            style={{ width: 90, borderRadius: 12, fontSize: 12 }}
                            disabled={!canManageFinance}
                            onBlur={(e) => {
                                commitCostChange(record.id, 'transportationCost', record.transportationCost, e.target.value);
                            }}
                            onPressEnter={(e: React.KeyboardEvent<HTMLInputElement>) => {
                                commitCostChange(record.id, 'transportationCost', record.transportationCost, e.currentTarget.value);
                                e.currentTarget.blur();
                            }}
                        />
                    </div>
                </div>
            )
        },
        {
            title: '毛利润',
            dataIndex: 'grossProfit',
            key: 'grossProfit',
            align: 'right',
            width: 120,
            render: (val, record) => {
                if (!isOrderProfitFinal(record)) {
                    return <Tag color="warning">成本待归集</Tag>;
                }
                const v = parseFloat(val);
                const color = v > 0 ? '#3f8600' : v < 0 ? '#cf1322' : '#000';
                return <span style={{ color, fontWeight: 'bold', fontSize: '15px' }}>¥{Number(val).toFixed(2)}</span>;
            },
        },
        {
            title: '利润率',
            dataIndex: 'profitRate',
            key: 'profitRate',
            align: 'center',
            width: 100,
            render: (val, record) => {
                if (!isOrderProfitFinal(record)) {
                    return <Tag color="default">待归集</Tag>;
                }
                const v = parseFloat(val);
                let color = 'default';
                if (v > 20) color = '#52c41a'; // Green
                else if (v > 10) color = '#faad14'; // Gold
                else if (v > 0) color = '#1890ff'; // Blue
                else if (v <= 0) color = '#f5222d'; // Red

                return (
                    <Tag color={color} style={{ borderRadius: 10, padding: '0 12px', fontWeight: '500' }}>
                        {val}%
                    </Tag>
                );
            },
        },
    ];

    const cardStyle = {
        borderRadius: 12,
        border: 'none',
        boxShadow: '0 4px 12px rgba(0,0,0,0.05)',
        overflow: 'hidden'
    };

    const gradientCard = (background: string) => ({
        ...cardStyle,
        background,
    });

    return (
        <div className="order-profit-page" style={{ margin: -24, padding: 24, background: 'var(--management-page-bg, #f0f2f5)', minHeight: '100%' }}>
            {/* KPI Cards */}
            <Row gutter={16} style={{ marginBottom: 24 }}>
                <Col span={6}>
                    <Card className="refined-summary-stat" data-summary-tone="info" style={gradientCard('var(--management-soft-primary-gradient)')} bodyStyle={{ padding: '20px 24px' }}>
                        <Statistic
                            title={<span className="refined-summary-label" style={{ color: 'var(--management-soft-primary-text)' }}>总销售额 (本页)</span>}
                            value={summary.totalSales}
                            precision={2}
                            prefix={<DollarOutlined className="refined-summary-icon" style={{ color: 'var(--management-soft-primary-text)' }} />}
                            valueStyle={{ color: 'var(--management-soft-primary-text)', fontWeight: 'bold' }}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card className="refined-summary-stat" data-summary-tone="neutral" style={gradientCard('var(--management-soft-warning-gradient)')} bodyStyle={{ padding: '20px 24px' }}>
                        <Statistic
                            title={<span className="refined-summary-label" style={{ color: 'var(--management-soft-warning-text)' }}>已归集总成本 (本页)</span>}
                            value={summary.totalCost}
                            precision={2}
                            prefix={<AccountBookOutlined className="refined-summary-icon" style={{ color: 'var(--management-soft-warning-text)' }} />}
                            valueStyle={{ color: 'var(--management-soft-warning-text)', fontWeight: 'bold' }}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card className="refined-summary-stat" data-summary-tone={summary.totalProfit >= 0 ? 'success' : 'danger'} style={gradientCard('var(--management-soft-success-gradient)')} bodyStyle={{ padding: '20px 24px' }}>
                        <Statistic
                            title={(
                                <Space size={6}>
                                    <span className="refined-summary-label" style={{ color: 'var(--management-soft-success-text)' }}>已归集毛利润 (本页)</span>
                                    {summary.pendingCostCount > 0 ? <Tag color="warning">{summary.pendingCostCount} 单待归集</Tag> : null}
                                </Space>
                            )}
                            value={summary.totalProfit}
                            precision={2}
                            prefix={summary.totalProfit >= 0 ? <RiseOutlined className="refined-summary-icon" style={{ color: 'var(--management-soft-success-text)' }} /> : <FallOutlined className="refined-summary-icon" style={{ color: '#cf1322' }} />}
                            valueStyle={{ color: summary.totalProfit >= 0 ? 'var(--management-soft-success-text)' : '#cf1322', fontWeight: 'bold' }}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card className="refined-summary-stat" data-summary-tone={summary.profitRate >= 0 ? 'success' : 'danger'} style={gradientCard('var(--management-soft-accent-gradient)')} bodyStyle={{ padding: '20px 24px' }}>
                        <Statistic
                            title={<span className="refined-summary-label" style={{ color: 'var(--management-soft-accent-text)' }}>已归集平均利润率</span>}
                            value={summary.profitRate}
                            precision={2}
                            suffix="%"
                            prefix={<PieChartOutlined className="refined-summary-icon" style={{ color: 'var(--management-soft-accent-text)' }} />}
                            valueStyle={{ color: 'var(--management-soft-accent-text)', fontWeight: 'bold' }}
                        />
                    </Card>
                </Col>
            </Row>

            <Row gutter={24}>
                <Col span={24}>
                    {/* Floating Filter Bar */}
                    <div style={{
                        background: 'white',
                        padding: '16px 24px',
                        borderRadius: '12px',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 24
                    }}>
                        <Space size="middle">
                            <span style={{ fontWeight: 600, fontSize: 16 }}>筛选:</span>
                            <Select
                                placeholder="选择客户"
                                style={{ width: 220 }}
                                allowClear
                                showSearch
                                optionFilterProp="label"
                                filterOption={(input, option) =>
                                    typeof option?.label === 'string' &&
                                    option.label.toLowerCase().includes(input.toLowerCase())
                                }
                                value={keyword || undefined}
                                onChange={(value) => setKeyword(value ?? '')}
                                options={customerOptions}
                            />
                            <RangePicker
                                value={dateRange}
                                onChange={handleDateRangeChange}
                                style={{ width: 260 }}
                            />
                            <Button type="primary" icon={<SearchOutlined />} onClick={() => fetchData(1)} shape="round">
                                查询
                            </Button>
                        </Space>
                        <Button icon={<ReloadOutlined />} onClick={() => {
                            setKeyword('');
                            setDateRange(null);
                            fetchData(1);
                        }}>重置</Button>
                    </div>
                </Col>
            </Row>

            <Row gutter={24}>
                {/* Main Data Table */}
                <Col span={16}>
                    <Card title="利润明细表" bordered={false} style={cardStyle} bodyStyle={{ padding: 0 }}>
                        <Table
                            columns={columns}
                            dataSource={data}
                            rowKey="id"
                            loading={loading}
                            pagination={{
                                ...pagination,
                                showSizeChanger: true,
                                onChange: (page, pageSize) => {
                                    if (pageSize !== pagination.pageSize) {
                                        setPagination(p => ({ ...p, pageSize }));
                                    } else {
                                        fetchData(page);
                                    }
                                }
                            }}
                        />
                    </Card>
                </Col>

                {/* Side Chart */}
                <Col span={8}>
                    <Card title="利润趋势 (Current View)" bordered={false} style={{ ...cardStyle, height: '100%' }}>
                        {data.length > 0 ? (
                            <LazyEChart option={chartOption} style={{ height: 500 }} />
                        ) : (
                            <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>暂无数据</div>
                        )}
                    </Card>
                </Col>
            </Row>

            <OrderProfitDetailDrawer
                open={detailDrawerVisible}
                orderId={detailOrderId}
                onClose={() => setDetailDrawerVisible(false)}
            />
        </div>
    );
};

export default OrderProfit;
