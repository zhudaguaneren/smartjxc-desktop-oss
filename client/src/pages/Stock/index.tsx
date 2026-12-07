import React, { useEffect, useMemo, useState } from 'react';
import { Tabs, Space } from 'antd';
import {
  SearchOutlined,
  WarningOutlined,
  EditOutlined,
  UnorderedListOutlined
} from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import StockQuery from './Query';
import StockWarning from './Warning';
import StockAdjust from './Adjust';
import StockLogs from './Logs';
import Stocktake from './Stocktake';
import { useUserStore } from '../../stores/userStore';
import './StockWorkspace.css';

const Stock: React.FC = () => {
  const { hasPermission } = useUserStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const canAdjustStock = hasPermission('stock:adjust');
  const requestedTab = searchParams.get('tab') || 'query';
  const stocktakeId = Number(searchParams.get('stocktakeId')) || undefined;

  const tabItems = useMemo(() => {
    const baseItems = [
      {
        key: 'query',
        label: (
          <Space>
            <SearchOutlined />
            库存查询
          </Space>
        ),
        children: <StockQuery />
      },
      {
        key: 'stocktake',
        label: (
          <Space>
            <EditOutlined />
            库存盘点
          </Space>
        ),
        children: <Stocktake initialId={stocktakeId} />
      },
      {
        key: 'logs',
        label: (
          <Space>
            <UnorderedListOutlined />
            库存流水
          </Space>
        ),
        children: (
          <div className="management-workspace stock-secondary-workspace stock-logs-view">
            <header className="management-page-heading"><h1>库存流水</h1><p>追溯商品出入库记录，核对数量变动与关联单据。</p></header>
            <StockLogs />
          </div>
        )
      }
    ];

    if (!canAdjustStock) {
      return baseItems;
    }

    return [
      baseItems[0],
      {
        key: 'warning',
        label: (
          <Space>
            <WarningOutlined />
            库存预警
          </Space>
        ),
        children: <StockWarning />
      },
      {
        key: 'adjust',
        label: (
          <Space>
            <EditOutlined />
            库存调整
          </Space>
        ),
        children: (
          <div className="management-workspace stock-secondary-workspace stock-adjust-view">
            <header className="management-page-heading"><h1>库存调整</h1><p>管理盘盈、盘亏与报损，核对每笔调整的状态和明细。</p></header>
            <StockAdjust />
          </div>
        )
      },
      baseItems[1],
      baseItems[2]
    ];
  }, [canAdjustStock, stocktakeId]);

  const allowedTabKeys = useMemo(() => tabItems.map((item) => item.key), [tabItems]);
  const resolvedTab = allowedTabKeys.includes(requestedTab) ? requestedTab : allowedTabKeys[0];
  const [activeTab, setActiveTab] = useState(resolvedTab);

  useEffect(() => {
    if (!resolvedTab) {
      return;
    }

    if (activeTab !== resolvedTab) {
      setActiveTab(resolvedTab);
    }

    if (requestedTab !== resolvedTab) {
      setSearchParams({ tab: resolvedTab }, { replace: true });
    }
  }, [activeTab, requestedTab, resolvedTab, setSearchParams]);

  const handleTabChange = (key: string) => {
    if (!allowedTabKeys.includes(key)) {
      return;
    }
    setActiveTab(key);
    setSearchParams({ tab: key });
  };

  return (
    <section className="stock-module" aria-label="库存管理">
      <Tabs
        className="management-section-tabs stock-module-tabs"
        activeKey={activeTab}
        onChange={handleTabChange}
        items={tabItems}
        size="large"
      />
    </section>
  );
};

export default Stock;
