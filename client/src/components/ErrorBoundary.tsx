import React from 'react';
import { Button, Result } from 'antd';
import { clientLogger } from '../utils/logger';
import { reportClientRenderError } from '../services/clientDiagnostics';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey: string;
  onRetry?: () => void;
  onBack?: () => void;
  diagnosticPathname?: string;
}

/** 页面异常只影响当前边界；导航变化后允许重新渲染正常页面。 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    void reportClientRenderError(error, this.props.diagnosticPathname);
    clientLogger.error('页面渲染异常:', error, errorInfo);
  }

  componentDidUpdate(previous: ErrorBoundaryProps) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const isDevelopment = import.meta.env?.DEV === true;
    return (
      <Result
        status="error"
        title="页面暂时无法显示"
        subTitle={isDevelopment ? this.state.error.message : '请重新加载此页后重试。若问题持续存在，请联系管理员。'}
        extra={<>
          <Button type="primary" onClick={this.props.onRetry || (() => window.location.reload())}>
            {this.props.onRetry ? '重新加载此页' : '刷新页面'}
          </Button>
          <Button onClick={this.props.onBack || (() => window.history.back())}>返回上一页</Button>
        </>}
      >
        {isDevelopment && this.state.error.stack ? <pre style={{ textAlign: 'left', whiteSpace: 'pre-wrap' }}>{this.state.error.stack}</pre> : null}
      </Result>
    );
  }
}
