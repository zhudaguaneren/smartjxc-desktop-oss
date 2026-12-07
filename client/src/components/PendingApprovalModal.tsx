import React, { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { Modal, Table, Tag, Empty, Typography, Space, Alert, Button, Spin } from 'antd';
import { ClockCircleOutlined, EyeOutlined, CarOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { getPendingApprovals, getPendingDeliveryAvailableQty, type PendingApprovalData, type PendingTodoItem } from '../services/pending';
import { useUserStore } from '../stores/userStore';
import { clientLogger } from '../utils/logger';
import { subscribeTodoRefresh } from '../utils/todoEvents';
import { getSessionRevision, subscribeSessionChange } from '../lib/sessionBoundary';

const { Text } = Typography;

type TodoItem = PendingTodoItem;

const PendingApprovalModal: React.FC = () => {
    const [visible, setVisible] = useState(false);
    const [data, setData] = useState<PendingApprovalData | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const navigate = useNavigate();
    const { token, user, hasPermission } = useUserStore();
    const canViewPending = hasPermission('pending:view');
    const canViewSales = hasPermission('sales:view');
    const canCreateDelivery = hasPermission('sales:edit');
    const canFetchPending = Boolean(token && user && canViewPending);
    const sessionRevision = useSyncExternalStore(subscribeSessionChange, getSessionRevision, getSessionRevision);
    const requestIdRef = useRef(0);

    const fetchPendingApprovals = useCallback(async () => {
        const currentSession = useUserStore.getState();
        if (!currentSession.token || !currentSession.user || !currentSession.hasPermission('pending:view')) {
            return;
        }
        const requestId = ++requestIdRef.current;
        const sessionRevision = getSessionRevision();
        const isCurrent = () => requestId === requestIdRef.current && sessionRevision === getSessionRevision();
        setLoading(true);
        try {
            const response = await getPendingApprovals();
            if (!isCurrent()) return;
            if (!response.success) throw new Error(response.message || '获取待办事项失败');
            setData(response.data);
            setError(null);
        } catch (error) {
            if (isCurrent()) {
                setError('待办事项加载失败，请重试');
                clientLogger.error('获取待办事项失败:', error);
            }
        } finally {
            if (isCurrent()) setLoading(false);
        }
    }, []);

    useEffect(() => {
        setData(null);
        setError(null);
        setVisible(false);
        setLoading(false);
        if (!canFetchPending) return;
        void fetchPendingApprovals();
        const unsubscribe = subscribeTodoRefresh(() => { void fetchPendingApprovals(); });
        return () => {
            requestIdRef.current += 1;
            unsubscribe();
        };
    }, [canFetchPending, fetchPendingApprovals, sessionRevision]);

    const handleOpen = () => {
        if (!canFetchPending) return;
        setVisible(true);
        void fetchPendingApprovals();
    };

    const handleClose = () => {
        setVisible(false);
    };

    const handleViewDetail = (record: TodoItem) => {
        if (!canViewSales) return;
        setVisible(false);
        navigate(`/sales/${record.id}`);
    };

    const handleGoToTodo = () => {
        setVisible(false);
        navigate('/todo');
    };

    const renderOrderLink = (text: string, record: TodoItem) => !canViewSales ? <Text>{text}</Text> : (
        <Button type="link" size="small" aria-label={`查看订单 ${text}`} onClick={() => handleViewDetail(record)}>
            {text}
        </Button>
    );

    const pendingDeliveryData = data?.pendingDeliveries?.orders ?? [];
    const totalCount = data?.pendingDeliveries?.total ?? 0;
    const readyDeliveryCount = pendingDeliveryData.filter(order => (getPendingDeliveryAvailableQty(order) ?? 0) > 0).length;
    const waitingDeliveryCount = pendingDeliveryData.filter(order => getPendingDeliveryAvailableQty(order) === 0).length;
    const unavailableDeliveryCount = pendingDeliveryData.length - readyDeliveryCount - waitingDeliveryCount;

    const deliveryContent = totalCount > 0 ? (
        <div>
            <Alert
                message={`${readyDeliveryCount} 单可立即送货，${waitingDeliveryCount} 单暂无可送数量${unavailableDeliveryCount ? `，${unavailableDeliveryCount} 单额度待同步` : ''}`}
                description="可立即送货表示可以创建待送单，实际库存在送达时复核。暂无可送数量或额度待同步时，请查看销售单核对进度。"
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
            />
            <Table
                dataSource={pendingDeliveryData}
                columns={[
                    {
                        title: '销售单号',
                        dataIndex: 'orderNo',
                        key: 'orderNo',
                        render: (text: string, record: TodoItem) => (
                            <Space>
                                <CarOutlined style={{ color: '#fa8c16' }} />
                                {renderOrderLink(text, record)}
                                {record.isOverdue ? <Tag color="warning">超过7天未更新</Tag> : null}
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
                        title: '状态',
                        dataIndex: 'deliveryStatusName',
                        key: 'deliveryStatusName',
                        width: 120,
                    },
                    {
                        title: '到货余量',
                        dataIndex: 'pendingQty',
                        key: 'pendingQty',
                        width: 100,
                        render: (value: number | undefined) => value ?? '—',
                    },
                    {
                        title: '可创建额度',
                        key: 'availableQty',
                        width: 110,
                        render: (_: unknown, record: TodoItem) => getPendingDeliveryAvailableQty(record) ?? '—',
                    },
                    {
                        title: '下一步',
                        key: 'action',
                        width: 150,
                        render: (_: unknown, record: TodoItem) => {
                            const availableQty = getPendingDeliveryAvailableQty(record);
                            const hasAvailableQty = availableQty !== undefined && availableQty > 0;
                            return hasAvailableQty && canCreateDelivery ? (
                            <Button type="link" size="small" onClick={() => {
                                setVisible(false);
                                navigate(`/deliveries/create?salesOrderId=${record.id}`);
                            }}>创建送货单</Button>
                        ) : (
                            <Space direction="vertical" size={0}>
                                <Text type="secondary">{availableQty === undefined ? '可创建额度暂不可用' : hasAvailableQty ? '无创建送货权限' : '暂无可送数量'}</Text>
                                {canViewSales
                                    ? <Button type="link" size="small" onClick={() => handleViewDetail(record)}>查看销售单</Button>
                                    : <Text type="secondary">请联系有权限人员核对进度</Text>}
                            </Space>
                            );
                        },
                    },
                ]}
                rowKey={(record) => `${record.type}-${record.id}`}
                size="small"
                pagination={false}
                scroll={{ x: 790, y: 240 }}
                locale={{ emptyText: <Empty description="暂无待送货单据" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            />
        </div>
    ) : null;

    if (!canViewPending || !token) {
        return null;
    }

    return (
        <>
        <Button
            type="text"
            icon={<ClockCircleOutlined />}
            aria-label={error ? '打开待办摘要，数据加载失败' : data ? `打开待办摘要，${totalCount} 项待处理` : '打开待办摘要，正在加载'}
            onClick={handleOpen}
        >
            待办 {data ? totalCount : error ? '未同步' : '…'}
        </Button>
        <Modal
            title={
                <Space>
                    <ClockCircleOutlined style={{ color: '#faad14' }} />
                    <span>待办摘要</span>
                    <Tag color={data ? 'warning' : 'default'}>{data ? `${totalCount} 项待处理` : error ? '尚未同步' : '正在加载'}</Tag>
                </Space>
            }
            open={visible}
            onCancel={handleClose}
            footer={
                <div style={{ textAlign: 'right' }}>
                    <Button onClick={handleClose} style={{ marginRight: 8 }}>
                        关闭
                    </Button>
                    <Button type="primary" icon={<EyeOutlined />} onClick={handleGoToTodo}>
                        查看全部待办
                    </Button>
                </div>
            }
            width={800}
            centered
        >
            <div style={{ marginTop: 8 }}>
                {error && <Alert
                    type="error"
                    showIcon
                    message={error}
                    description={data ? '下方保留上次成功加载的内容，可能不是最新状态。' : undefined}
                    action={<Button size="small" loading={loading} onClick={() => { void fetchPendingApprovals(); }}>重试</Button>}
                    style={{ marginBottom: 16 }}
                />}
                <Spin spinning={loading}>
                    {!data && !error ? <Text type="secondary">正在加载待办事项</Text> : null}
                    {data && totalCount === 0 ? <Empty description="暂无需要关注的待办" image={Empty.PRESENTED_IMAGE_SIMPLE} /> : null}
                    {deliveryContent}
                </Spin>
            </div>
        </Modal>
        </>
    );
};

export default PendingApprovalModal;
