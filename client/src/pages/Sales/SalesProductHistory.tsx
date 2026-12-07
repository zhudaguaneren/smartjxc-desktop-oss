import React, { useEffect, useState } from 'react';
import { Button, Card, Col, message, Modal, Row, Select, Space, Table, Tag, Typography } from 'antd';
import { HistoryOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { salesService, type SalesProductHistoryItem as ProductHistoryItem, type SalesProductHistoryPayload as ProductHistoryData } from '../../services/sales';
import { productService, type Product } from '../../services/products';
import { clientLogger } from '../../utils/logger';

const { Text } = Typography;

export const SalesProductHistory = () => {
  const [products, setProducts] = useState<Product[]>([]);
  // 产品销售历史
  const [selectedProductId, setSelectedProductId] = useState<number>();
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [historyData, setHistoryData] = useState<ProductHistoryData | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    let active = true;
    // 历史查询使用完整商品集，不能被商品列表默认分页截断。
    void productService.getAllProducts().then((res) => {
      if (active && res.success) setProducts(Array.isArray(res.data) ? res.data : []);
    });
    return () => { active = false; };
  }, []);

  // 查询产品销售历史
  const fetchProductHistory = async (productId: number) => {
    setHistoryLoading(true);
    try {
      const res = await salesService.getProductHistory(productId);
      if (res.success && res.data) {
        setHistoryData(res.data);
        setHistoryModalVisible(true);
      } else {
        message.error(res.message || '查询失败');
      }
    } catch (error) {
      clientLogger.error('查询产品销售历史失败:', error);
      message.error('查询失败');
    } finally {
      setHistoryLoading(false);
    }
  };

  // 点击查询产品历史
  const handleProductHistorySearch = () => {
    if (!selectedProductId) {
      message.warning('请先选择产品');
      return;
    }
    fetchProductHistory(selectedProductId);
  };

  return (
    <>
          <div className="management-history-actions">
            <Select
              aria-label="查询产品销售历史"
              placeholder="选择产品查询历史"
              value={selectedProductId}
              onChange={setSelectedProductId}
              options={products.map(p => ({ label: `${p.name} (${p.code})`, value: p.id }))}
              allowClear
              showSearch
              optionFilterProp="label"
            />
            <Button icon={<HistoryOutlined />} onClick={handleProductHistorySearch} loading={historyLoading}>
              产品销售历史
            </Button>
          </div>
      <Modal
        title={
          <Space>
            <HistoryOutlined />
            <span>产品销售历史</span>
            {historyData && <Tag color="blue">{historyData.product.name}</Tag>}
          </Space>
        }
        open={historyModalVisible}
        onCancel={() => setHistoryModalVisible(false)}
        footer={null}
        width={800}
      >
        {historyData && (
          <>
            <Row gutter={16} style={{ marginBottom: 24 }}>
              <Col span={8}>
                <Card size="small" style={{ background: 'var(--management-soft-accent-gradient)', color: 'var(--management-soft-accent-text)' }}>
                  <div style={{ fontSize: 12, opacity: 0.88 }}>总客户数</div>
                  <div style={{ fontSize: 24, fontWeight: 'bold' }}>{historyData.totalCustomers} 个</div>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small" style={{ background: 'var(--management-soft-success-gradient)', color: 'var(--management-soft-success-text)' }}>
                  <div style={{ fontSize: 12, opacity: 0.88 }}>总销售数量</div>
                  <div style={{ fontSize: 24, fontWeight: 'bold' }}>{historyData.totalQuantity}</div>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small" style={{ background: 'var(--management-soft-warning-gradient)', color: 'var(--management-soft-warning-text)' }}>
                  <div style={{ fontSize: 12, opacity: 0.88 }}>总销售金额</div>
                  <div style={{ fontSize: 24, fontWeight: 'bold' }}>¥{historyData.totalAmount.toFixed(2)}</div>
                </Card>
              </Col>
            </Row>

            <Table
              dataSource={historyData.history}
              rowKey="customerId"
              size="small"
              pagination={false}
              scroll={{ y: 300 }}
              columns={[
                {
                  title: '客户名称',
                  dataIndex: 'customerName',
                  width: 150,
                },
                {
                  title: '销售次数',
                  dataIndex: 'salesCount',
                  width: 100,
                  align: 'center' as const,
                  render: (value: number) => <Tag color="blue">{value} 次</Tag>,
                },
                {
                  title: '总数量',
                  dataIndex: 'totalQuantity',
                  width: 100,
                  align: 'right' as const,
                },
                {
                  title: '销售单价',
                  width: 100,
                  align: 'right' as const,
                  render: (_value: unknown, record: ProductHistoryItem) => (
                    <Text>¥{(record.totalAmount / record.totalQuantity).toFixed(2)}</Text>
                  ),
                },
                {
                  title: '总金额',
                  dataIndex: 'totalAmount',
                  width: 120,
                  align: 'right' as const,
                  render: (value: number) => <Text strong style={{ color: '#52c41a' }}>¥{value.toFixed(2)}</Text>,
                },
                {
                  title: '最后销售日期',
                  dataIndex: 'lastSaleDate',
                  width: 120,
                  render: (value: string) => dayjs(value).format('YYYY-MM-DD'),
                },
              ]}
            />
          </>
        )}
      </Modal>
    </>
  );
};
