import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

/**
 * 应用级错误边界：渲染异常时给出可恢复的兜底界面，避免整页白屏。
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[AppErrorBoundary]", error, info);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="boot-screen error-boundary" role="alert">
        <AlertTriangle size={26} />
        <strong>页面出现异常</strong>
        <span>请刷新后重试；若问题持续存在，请联系管理员。</span>
        <button type="button" className="btn btn-primary" onClick={this.handleReload}>
          <RefreshCw size={15} /> 重新加载
        </button>
      </div>
    );
  }
}
