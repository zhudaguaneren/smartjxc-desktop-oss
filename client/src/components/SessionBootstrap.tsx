import { useEffect, useState, type ReactNode } from 'react';
import { Button, Result, Spin } from 'antd';
import { refreshExpiringBrowserSessions, restoreBrowserSessions } from '../lib/browserSession';

export function SessionBootstrap({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    restoreBrowserSessions().then(() => { if (current) setState('ready'); },
      () => { if (current) setState('failed'); });
    return () => { current = false; };
  }, [attempt]);
  useEffect(() => {
    if (state !== 'ready') return;
    const refresh = () => { void refreshExpiringBrowserSessions(); };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [state]);
  if (state === 'failed') return <Result status="warning" title="暂时无法恢复登录会话"
    subTitle="请检查网络连接后重试。" extra={<Button onClick={() => { setState('loading'); setAttempt((value) => value + 1); }}>重试</Button>} />;
  if (state !== 'ready') return <div role="status" aria-label="正在恢复登录会话" style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}><Spin size="large" /></div>;
  return children;
}
