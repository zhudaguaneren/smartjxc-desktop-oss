import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App as AntdApp } from 'antd';
// 应用组合层接入 AI 缓存清理，通用认证与传输层不依赖 AI 功能。
import './lib/aiSessionBoundary';
import App from './App';
import { SessionBootstrap } from './components/SessionBootstrap';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AntdApp>
        <SessionBootstrap><App /></SessionBootstrap>
      </AntdApp>
    </BrowserRouter>
  </React.StrictMode>
);
