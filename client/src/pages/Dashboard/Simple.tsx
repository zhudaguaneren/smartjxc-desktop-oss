import React from 'react';
import { ArrowRightOutlined, ShoppingCartOutlined, ShoppingOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { useUserStore } from '../../stores/userStore';
import { RefinedWorkspace } from '../../components/Workspace/RefinedWorkspace';
import './Simple.css';

const businessLinks = [
  { title: '采购管理', to: '/purchase', permission: 'purchases:view', detail: '草稿、入库与采购退货' },
  { title: '销售管理', to: '/sales', permission: 'sales:view', detail: '销售、收款与退货' },
  { title: '报价管理', to: '/quotes', permission: 'quotes:view', detail: '报价、客户反馈与转单' },
  { title: '送货管理', to: '/deliveries', permission: 'sales:view', detail: '普通送货与分批履约' },
  { title: '库存管理', to: '/stock', permission: 'stock:view', detail: '库存、调整与盘点' },
  { title: '商品管理', to: '/products', permission: 'products:view', detail: '商品资料与分类' },
];
const reportLinks = [
  { title: '经营概览', to: '/dashboard/report', permission: 'dashboard:view' },
  { title: '采购报表', to: '/purchase/report', permission: 'purchases:report' },
  { title: '销售报表', to: '/sales/report', permission: 'sales:report' },
  { title: '财务管理', to: '/finance', permission: 'finance:view' },
];

const SimpleDashboard: React.FC = () => {
  const user = useUserStore(state => state.user);
  const hasPermission = useUserStore(state => state.hasPermission);
  const reports = reportLinks.filter(item => hasPermission(item.permission));
  return (
    <RefinedWorkspace className="simple-dashboard">
      <header className="workbench-heading">
        <div><p className="workbench-eyebrow">日常业务</p><h1>工作台</h1><p>{user?.realName || user?.username || '管理员'}，从这里开始今天的工作。</p></div>
        <time dateTime={dayjs().format('YYYY-MM-DD')}>{dayjs().locale('zh-cn').format('YYYY年M月D日 dddd')}</time>
      </header>
      <section aria-label="快捷开单" className="workbench-create">
        {hasPermission('purchases:create') && <Link to="/purchase/create" className="workbench-create-link"><ShoppingCartOutlined aria-hidden="true" /><span><strong>新建采购单</strong><small>选择供应商，登记采购商品</small></span><ArrowRightOutlined aria-hidden="true" /></Link>}
        {hasPermission('sales:create') && <Link to="/sales/create" className="workbench-create-link"><ShoppingOutlined aria-hidden="true" /><span><strong>新建销售单</strong><small>选择客户，办理销售出库</small></span><ArrowRightOutlined aria-hidden="true" /></Link>}
      </section>
      <section aria-labelledby="workbench-business-title"><h2 id="workbench-business-title">业务办理</h2><div className="workbench-links">
        {businessLinks.filter(item => hasPermission(item.permission)).map(item => <Link key={item.to} to={item.to} className="workbench-link"><strong>{item.title}</strong><span>{item.detail}</span><ArrowRightOutlined aria-hidden="true" /></Link>)}
      </div></section>
      {reports.length > 0 && <section aria-labelledby="workbench-reports-title" className="workbench-reports"><h2 id="workbench-reports-title">业务报表</h2><nav aria-label="业务报表">{reports.map(item => <Link key={item.to} to={item.to}>{item.title}<ArrowRightOutlined aria-hidden="true" /></Link>)}</nav></section>}
    </RefinedWorkspace>
  );
};

export default SimpleDashboard;
