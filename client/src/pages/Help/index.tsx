import React from 'react';
import { Tabs } from 'antd';
import { useSearchParams } from 'react-router-dom';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
const Guide = lazyWithRetry(() => import('../Guide'), '../Guide');
const About = lazyWithRetry(() => import('../About'), '../About');

const Help: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const activeKey = params.get('section') === 'about' ? 'about' : 'guide';
  return <div className="help-page">
    <header className="management-page-heading"><h1>帮助</h1><p>查看业务指南和应用信息。</p></header>
    <Tabs activeKey={activeKey} onChange={value => setParams({ section: value }, { replace: true })} items={[
      { key: 'guide', label: '使用指南', children: <div className="refined-module-guide"><React.Suspense fallback={null}><Guide /></React.Suspense></div> },
      { key: 'about', label: '关于应用', children: <div className="refined-module-about"><React.Suspense fallback={null}><About /></React.Suspense></div> },
    ]} />
  </div>;
};
export default Help;
