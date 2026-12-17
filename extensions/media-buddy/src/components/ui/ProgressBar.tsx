export function ProgressBar({ value }: { value: number }) {
  const safe = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      className="progress-track"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={safe}
      aria-label={`进度 ${safe}%`}
    >
      <div className="progress-fill" style={{ width: `${safe}%` }} />
    </div>
  );
}
