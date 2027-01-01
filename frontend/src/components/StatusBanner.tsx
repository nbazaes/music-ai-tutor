import { AlertCircle, Loader2 } from "lucide-react";

interface StatusBannerProps {
  message: string | null;
  isError?: boolean;
  progressPct?: number | null;
}

export function StatusBanner({
  message,
  isError = false,
  progressPct = null,
}: StatusBannerProps) {
  if (!message) return null;
  const showProgress =
    !isError &&
    typeof progressPct === "number" &&
    progressPct > 0 &&
    progressPct < 100;

  return (
    <section className={`status-banner${isError ? " error" : ""}`} role="status">
      <div className="status-banner-main">
        {isError ? (
          <AlertCircle size={16} aria-hidden="true" />
        ) : (
          <Loader2 size={16} className="spin-icon" aria-hidden="true" />
        )}
        <span>{message}</span>
        {showProgress && (
          <span className="status-banner-pct tabular">{Math.round(progressPct)}%</span>
        )}
      </div>

      {showProgress && (
        <div className="status-progress-track" aria-hidden="true">
          <div
            className="status-progress-fill"
            style={{ transform: `scaleX(${Math.min(1, Math.max(0.02, progressPct / 100))})` }}
          />
        </div>
      )}
    </section>
  );
}
