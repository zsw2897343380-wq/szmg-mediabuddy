import { AlertTriangle } from "lucide-react";

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-banner" role="alert">
      <AlertTriangle size={16} />
      <span>{message}</span>
      {onRetry ? (
        <button type="button" className="text-btn" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}
