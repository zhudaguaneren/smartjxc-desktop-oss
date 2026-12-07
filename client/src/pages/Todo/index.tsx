import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    Table,
    Tabs,
    Tag,
    Space,
    Typography,
    Badge,
    Empty,
    Spin,
    Button,
    Alert,
    Result,
    Radio,
} from 'antd';
import {
    ReloadOutlined,
    CarOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { getPendingApprovals, getPendingDeliveryAvailableQty, type PendingApprovalData, type PendingTodoItem } from '../../services/pending';
import { clientLogger } from '../../utils/logger';
import { useUserStore } from '../../stores/userStore';
import { subscribeTodoRefresh } from '../../utils/todoEvents';
import { getSessionRevision } from '../../lib/sessionBoundary';
import { useWorkspacePageActive } from '../../components/Layout/workspaceActivity';
import './Todo.css';

const { Text } = Typography;

type TodoItem = PendingTodoItem;
type TodoData = PendingApprovalData;

const Todo: React.FC = () => {
    const [data, setData] = useState<TodoData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
    const [deliveryFilter, setDeliveryFilter] = useState('all');
    const navigate = useNavigate();
    const { token, hasPermission } = useUserStore();
    const canViewPending = hasPermission('pending:view');
    const isPageActive = useWorkspacePageActive();
    const canViewSales = hasPermission('sales:view');
    const canCreateDelivery = hasPermission('sales:edit');
    const totalCount = data?.pendingDeliveries?.total ?? 0;
    const requestIdRef = useRef(0);

    const fetchData = useCallback(async (silent = false) => {
        if (!token || !canViewPending) {
            setLoading(false);
            return;
        }

        const requestId = ++requestIdRef.current;
        const sessionRevision = getSessionRevision();
        const isCurrent = () => requestId === requestIdRef.current && sessionRevision === getSessionRevision();
        if (!silent) setLoading(true);
        try {
            const response = await getPendingApprovals();
            if (!isCurrent()) return;
            if (!response.success) throw new Error(response.message || '获取待办事项失败');
            setData(response.data);
            setError(null);
            setLastUpdated(new Date());
        } catch (error) {
            if (isCurrent()) {
                setError('待办事项加载失败，请重试');
                clientLogger.error('获取待办事项失败:', error);
            }
        } finally {
            if (isCurrent()) setLoading(false);
        }
    }, [canViewPending, token]);

    useEffect(() => {
        if (!isPageActive) return;
        void fetchData();
        if (!token || !canViewPending) return;
        const unsubscribe = subscribeTodoRefresh(() => { void fetchData(true); });
        return () => {
            requestIdRef.current += 1;
            unsubscribe();
        };
    }, [canViewPending, fetchData, isPageActive, token]);

    if (!canViewPending) {
        return (
            <Result
                status="403"
                title="403"
                subTitle="抱歉，您没有查看待办事项的权限"
            />
        );
    }

    const handleViewDetail = (record: TodoItem) => {
        if (!canViewSales) return;
        navigate(`/sales/${record.id}`, { state: { from: '/todo' } });
    };

    const renderOrderLink = (text: string, record: TodoItem) => !canViewSales ? <Text>{text}</Text> : (
        <Button
            type="link"
            className="todo-order-link"
            aria-label={`查看订单 ${text}`}
            onClick={() => handleViewDetail(record)}
        >
            {text}
        </Button>
    );

    const deliveryOrders = data?.pendingDeliveries?.orders ?? [];
    const readyDeliveryCount = deliveryOrders.filter(order => (getPendingDeliveryAvailableQty(order) ?? 0) > 0).length;
    const waitingDeliveryCount = deliveryOrders.filter(order => getPendingDeliveryAvailableQty(order) === 0).length;
    const unavailableDeliveryCount = deliveryOrders.length - readyDeliveryCount - waitingDeliveryCount;
    const filteredDeliveryOrders = deliveryOrders.filter(order => {
        if (deliveryFilter === 'all') return true;
        const availableQty = getPendingDeliveryAvailableQty(order);
        return deliveryFilter === 'ready' ? (availableQty ?? 0) > 0 : availableQty === 0;
    });

    const tabItems = [
        {
            key: 'delivery',
            label: (
                <Space>
                    <CarOutlined />
                    待送货
                    <Badge
                        count={totalCount}
                        className="todo-tab-count"
                        size="small"
                        showZero={false}
                    />
                    {(data?.pendingDeliveries?.overdueCount || 0) > 0 && (
                        <Tag color="error" style={{ marginLeft: 4 }}>
                            {data?.pendingDeliveries?.overdueCount}单超过7天未更新
                        </Tag>
                    )}
                </Space>
            ),
            children: (
                <div className="todo-tab-content">
                    <Alert
                        message={`${readyDeliveryCount} 单可立即送货，${waitingDeliveryCount} 单暂无可送数量${unavailableDeliveryCount ? `，${unavailableDeliveryCount} 单额度待同步` : ''}`}
                        description="可立即送货表示可以创建待送单，实际库存在送达时复核。暂无可送数量或额度待同步时，请查看销售单核对进度；更新时间不代表约定交付日期。"
                        type="info"
                        showIcon
                        className="todo-context"
                    />
                    <Radio.Group
                        className="todo-delivery-filter"
                        aria-label="送货可处理性"
                        value={deliveryFilter}
                        onChange={event => setDeliveryFilter(event.target.value)}
                        optionType="button"
                        options={[
                            { label: `全部 ${deliveryOrders.length}`, value: 'all' },
                            { label: `可立即送货 ${readyDeliveryCount}`, value: 'ready' },
                            { label: `暂无可送数量 ${waitingDeliveryCount}`, value: 'waiting' },
                        ]}
                    />
                    <Table
                        className="todo-table"
                        scroll={{ x: 920 }}
                        dataSource={filteredDeliveryOrders}
                        columns={[
                            {
                                title: '订单号',
                                dataIndex: 'orderNo',
                                key: 'orderNo',
                                width: 240,
                                render: (text: string, record: TodoItem) => (
                                    <Space>
                                        {renderOrderLink(text, record)}
                                        {record.isOverdue && <Tag color="warning">超过7天未更新</Tag>}
                                    </Space>
                                ),
                            },
                            {
                                title: '客户',
                                dataIndex: 'customerName',
                                key: 'customerName',
                                render: (text: string) => <Text>{text || '-'}</Text>,
                            },
                            {
                                title: '送货状态',
                                dataIndex: 'deliveryStatusName',
                                key: 'deliveryStatusName',
                                width: 100,
                                render: (text: string, record: TodoItem) => (
                                    <Tag color={record.deliveryStatus === 'partial' ? 'warning' : 'default'}>
                                        {text}
                                    </Tag>
                                ),
                            },
                            {
                                title: '送货进度',
                                key: 'progress',
                                width: 150,
                                render: (_: unknown, record: TodoItem) => {
                                    const availableQty = getPendingDeliveryAvailableQty(record);
                                    return (
                                        <Space direction="vertical" size={0}>
                                            <Text>{record.deliveredQty || 0} / {record.totalQty || 0}</Text>
                                            <Text type="secondary">到货余量: {record.pendingQty ?? '—'}</Text>
                                            <Text className="todo-available-quantity">
                                                {availableQty === undefined
                                                    ? '额度待同步'
                                                    : availableQty > 0 ? `可立即送货: ${availableQty}` : '暂无可送数量'}
                                            </Text>
                                        </Space>
                                    );
                                },
                            },
                            {
                                title: '距上次更新',
                                dataIndex: 'daysSinceUpdate',
                                key: 'daysSinceUpdate',
                                width: 100,
                                render: (days: number, record: TodoItem) => (
                                    <Text type={record.isOverdue ? 'danger' : 'secondary'}>
                                        {days}天
                                    </Text>
                                ),
                            },
                            {
                                title: '操作',
                                key: 'action',
                                width: 160,
                                render: (_: unknown, record: TodoItem) => {
                                    const availableQty = getPendingDeliveryAvailableQty(record);
                                    const hasAvailableQty = availableQty !== undefined && availableQty > 0;
                                    return hasAvailableQty && canCreateDelivery ?
                                        <Button
                                            type="primary"
                                            size="small"
                                            icon={<CarOutlined />}
                                            onClick={() => navigate(`/deliveries/create?salesOrderId=${record.id}`, { state: { from: '/todo' } })}
                                        >
                                            创建送货单
                                        </Button>
                                    : <Space direction="vertical" size={0}>
                                        <Text type="secondary">{availableQty === undefined ? '可创建额度暂不可用' : hasAvailableQty ? '无创建送货权限' : '暂无可送数量'}</Text>
                                        {canViewSales
                                            ? <Button type="link" size="small" onClick={() => handleViewDetail(record)}>查看销售单</Button>
                                            : <Text type="secondary">请联系有权限人员核对进度</Text>}
                                    </Space>;
                                },
                            },
                        ]}
                        rowKey={(record) => `delivery-${record.id}`}
                        pagination={{ pageSize: 10 }}
                        locale={{
                            emptyText: (
                                <Empty
                                    description={deliveryFilter === 'ready' ? '暂无可立即送货的订单' : deliveryFilter === 'waiting' ? '暂无需要核对进度的订单' : '暂无待送货订单'}
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    className="todo-empty"
                                />
                            ),
                        }}
                    />
                </div>
            ),
        },
    ];

    return (
        <div className="todo-page">
            <header className="management-page-heading todo-heading">
                <div>
                    <h1>待办事项</h1>
                    <p>处理普通待送货任务</p>
                    {lastUpdated && <Text type="secondary">最近更新 {dayjs(lastUpdated).format('HH:mm:ss')}</Text>}
                </div>
                <Button
                    icon={<ReloadOutlined />}
                    onClick={() => { void fetchData(); }}
                    loading={loading}
                >
                    刷新列表
                </Button>
            </header>

            {error && <Alert
                type="error"
                showIcon
                message={error}
                description={data ? '下方保留上次成功加载的内容，可能不是最新状态。' : '尚未取得待办数据，请重试后查看。'}
                action={<Button loading={loading} onClick={() => { void fetchData(); }}>重试</Button>}
                className="todo-load-error"
            />}
            {!data && loading && <div role="status" className="todo-initial-loading"><Spin /> 正在加载待办事项</div>}

            {data && (
                <section className="todo-summary" aria-label="待办概况">
                    <div className="todo-metric refined-summary-stat" data-summary-tone="warning">
                        <span className="refined-summary-label">待送货</span>
                        <strong className="refined-summary-value">{totalCount}</strong>
                    </div>
                </section>
            )}

            {data && <section className="todo-register" aria-label="待办任务列表">
                <div className="todo-register-heading">
                    <h2>任务清单</h2>
                    <span>共 {totalCount} 项任务需要关注</span>
                </div>
                <Spin spinning={loading}>
                    <Tabs
                        className="management-section-tabs todo-tabs"
                        items={tabItems}
                    />
                </Spin>
            </section>}
        </div>
    );
};

export default Todo;
