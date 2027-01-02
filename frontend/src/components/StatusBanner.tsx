import { AlertCircle, Loader2, Maximize2, X } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";

interface StatusBannerProps {
  message: string | null;
  isError?: boolean;
  progressPct?: number | null;
  canExpand?: boolean;
  onExpand?: () => void;
  onDismiss?: () => void;
}

export function StatusBanner({
  message,
  isError = false,
  progressPct = null,
  canExpand = false,
  onExpand,
  onDismiss,
}: StatusBannerProps) {
  const { t } = useI18n();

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
        <span className="status-banner-text">{message}</span>

        <div className="status-banner-actions">
          {showProgress && (
            <span className="status-banner-pct tabular">{Math.round(progressPct)}%</span>
          )}
          {canExpand && onExpand && !isError && (
            <button
              type="button"
              className="status-banner-btn"
              onClick={onExpand}
            >
              <Maximize2 size={13} aria-hidden="true" />
              <span>{t.analysisExpand}</span>
            </button>
          )}
          {isError && onDismiss && (
            <button
              type="button"
              className="status-banner-dismiss"
              aria-label={t.analysisClose}
              onClick={onDismiss}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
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
