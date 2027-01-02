import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Loader2,
  Minimize2,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import type { AnalysisProfile } from "../api/types";
import { useI18n } from "../i18n/I18nContext";

export interface ActiveAnalysisState {
  songId: string | null;
  filename: string;
  message: string;
  progressPct: number | null;
  stage: string | null;
  isError: boolean;
  startedAt: number;
}

interface AnalysisModalProps {
  analysis: ActiveAnalysisState | null;
  minimized: boolean;
  profile?: AnalysisProfile;
  onMinimize: () => void;
  onCloseError: () => void;
}

function resolveStageIndex(stage: string | null, progressPct: number | null): number {
  switch (stage) {
    case "uploading":
    case "queued":
    case "starting":
      return 0;
    case "separation":
      return 1;
    case "structure":
      return 2;
    case "chords":
    case "notes":
    case "key":
      return 3;
    case "fusion":
      return 4;
    case "done":
      return 5;
    default:
      break;
  }

  if (typeof progressPct === "number") {
    if (progressPct >= 90) return 4;
    if (progressPct >= 55) return 3;
    if (progressPct >= 35) return 2;
    if (progressPct >= 15) return 1;
  }
  return 0;
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function AnalysisModal({
  analysis,
  minimized,
  profile,
  onMinimize,
  onCloseError,
}: AnalysisModalProps) {
  const { t } = useI18n();
  const [elapsedMs, setElapsedMs] = useState(0);

  const open = Boolean(analysis) && !minimized;

  useEffect(() => {
    if (!analysis || analysis.isError) return;
    setElapsedMs(Date.now() - analysis.startedAt);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - analysis.startedAt);
    }, 1000);
    return () => window.clearInterval(id);
  }, [analysis]);

  useEffect(() => {
    if (!open || !analysis) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (analysis?.isError) {
          onCloseError();
        } else {
          onMinimize();
        }
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, analysis, onMinimize, onCloseError]);

  if (!open || !analysis) return null;

  const currentStep = resolveStageIndex(analysis.stage, analysis.progressPct);
  const clampedPct =
    typeof analysis.progressPct === "number"
      ? Math.min(100, Math.max(2, Math.round(analysis.progressPct)))
      : 8;

  const steps = [
    {
      id: "prepare",
      title: t.analysisStepPrepare,
      desc: t.analysisStepPrepareDesc,
    },
    {
      id: "separation",
      title: t.analysisStepSeparation,
      desc: t.analysisStepSeparationDesc,
    },
    {
      id: "structure",
      title: t.analysisStepStructure,
      desc: t.analysisStepStructureDesc,
    },
    {
      id: "harmony",
      title: t.analysisStepHarmony,
      desc: t.analysisStepHarmonyDesc,
    },
    {
      id: "fusion",
      title: t.analysisStepFusion,
      desc: t.analysisStepFusionDesc,
    },
  ];

  const handleBackdropDismiss = () => {
    if (analysis.isError) {
      onCloseError();
    } else {
      onMinimize();
    }
  };

  return (
    <div
      className="analysis-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleBackdropDismiss();
      }}
    >
      <div
        className={`analysis-modal${analysis.isError ? " is-error" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="analysis-modal-title"
      >
        <div className="analysis-modal-header">
          <div className="analysis-header-main">
            <div
              className={`analysis-header-icon${analysis.isError ? " error" : ""}`}
              aria-hidden="true"
            >
              {analysis.isError ? (
                <AlertCircle size={20} />
              ) : (
                <span className="analysis-eq-bars">
                  <span />
                  <span />
                  <span />
                  <span />
                </span>
              )}
            </div>
            <div className="analysis-header-copy">
              <h2 id="analysis-modal-title" className="analysis-modal-title">
                {analysis.isError ? t.analysisModalErrorTitle : t.analysisModalTitle}
              </h2>
              <p className="analysis-modal-filename" title={analysis.filename}>
                {analysis.filename}
              </p>
            </div>
          </div>

          {analysis.isError ? (
            <button
              type="button"
              className="transport-icon-btn"
              aria-label={t.analysisClose}
              title={t.analysisClose}
              onClick={onCloseError}
            >
              <X size={18} />
            </button>
          ) : (
            <button
              type="button"
              className="analysis-minimize-icon-btn"
              aria-label={t.analysisMinimize}
              title={t.analysisMinimizeToTop}
              onClick={onMinimize}
            >
              <Minimize2 size={15} aria-hidden="true" />
              <span>{t.analysisMinimize}</span>
            </button>
          )}
        </div>

        <div className="analysis-modal-body">
          {analysis.isError ? (
            <div className="analysis-error-box" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{analysis.message}</span>
            </div>
          ) : (
            <>
              <div className="analysis-progress-block">
                <div className="analysis-progress-meta">
                  <span className="analysis-live-message" aria-live="polite">
                    {analysis.message}
                  </span>
                  <span className="analysis-pct tabular">{clampedPct}%</span>
                </div>

                <div
                  className="analysis-progress-track"
                  role="progressbar"
                  aria-valuenow={clampedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="analysis-progress-fill"
                    style={{ transform: `scaleX(${clampedPct / 100})` }}
                  />
                </div>

                <div className="analysis-submeta">
                  <span className="analysis-meta-chip tabular">
                    <Clock size={12} aria-hidden="true" />
                    <span>{t.analysisElapsed(formatElapsed(elapsedMs))}</span>
                  </span>
                  {profile && (
                    <span className="analysis-meta-chip">
                      {profile === "fast" ? (
                        <Zap size={12} aria-hidden="true" />
                      ) : (
                        <Sparkles size={12} aria-hidden="true" />
                      )}
                      <span>
                        {profile === "fast" ? t.profileFastTitle : t.profileMaxTitle}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <ol className="analysis-steps" aria-label={t.analysisModalTitle}>
                {steps.map((step, index) => {
                  const status =
                    index < currentStep
                      ? "done"
                      : index === currentStep
                        ? "active"
                        : "pending";
                  return (
                    <li
                      key={step.id}
                      className={`analysis-step ${status}`}
                      aria-current={status === "active" ? "step" : undefined}
                    >
                      <span className="analysis-step-indicator" aria-hidden="true">
                        {status === "done" ? (
                          <Check size={13} strokeWidth={2.6} />
                        ) : status === "active" ? (
                          <Loader2 size={13} className="spin-icon" />
                        ) : (
                          <span className="analysis-step-dot" />
                        )}
                      </span>
                      <div className="analysis-step-copy">
                        <span className="analysis-step-title">{step.title}</span>
                        <span className="analysis-step-desc">{step.desc}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <p className="analysis-bg-hint">{t.analysisBackgroundHint}</p>
            </>
          )}
        </div>

        <div className="analysis-modal-footer">
          {analysis.isError ? (
            <button
              type="button"
              className="btn-primary-sm"
              onClick={onCloseError}
            >
              {t.analysisClose}
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary-sm analysis-minimize-footer-btn"
              onClick={onMinimize}
            >
              <Minimize2 size={14} aria-hidden="true" />
              <span>{t.analysisMinimizeToTop}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
