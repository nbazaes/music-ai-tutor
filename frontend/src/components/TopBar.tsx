import { Home, Library, MessageSquareText, Music2, Settings, Upload } from "lucide-react";
import type { ConnectionConfig, HealthResponse } from "../api/types";
import { useI18n } from "../i18n/I18nContext";
import type { AppView } from "./EntryMenu";

interface TopBarProps {
  activeView: AppView;
  hasActiveSong: boolean;
  songsCount: number;
  health: HealthResponse | null;
  healthError: boolean;
  connection: ConnectionConfig;
  onNavigate: (view: AppView) => void;
  onOpenSettings: () => void;
}

export function TopBar({
  activeView,
  hasActiveSong,
  songsCount,
  health,
  healthError,
  connection,
  onNavigate,
  onOpenSettings,
}: TopBarProps) {
  const { locale, setLocale, t } = useI18n();

  let statusClass = "status-dot";
  if (healthError) {
    statusClass = "status-dot error";
  } else if (health) {
    const ready = Boolean(health.llm_configured ?? health.gemini_configured);
    statusClass = ready ? "status-dot ok" : "status-dot warn";
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="brand brand-btn"
          onClick={() => onNavigate("menu")}
          title={t.navHome}
        >
          <span className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="9" width="2.8" height="6" rx="1.4" fill="currentColor" />
              <rect x="8.2" y="5" width="2.8" height="14" rx="1.4" fill="currentColor" />
              <rect x="13.4" y="3" width="2.8" height="18" rx="1.4" fill="currentColor" />
              <rect x="18.6" y="7" width="2.8" height="10" rx="1.4" fill="currentColor" />
            </svg>
          </span>
          <h1 className="brand-title">{t.appTitle}</h1>
        </button>

        <nav className="topbar-nav" aria-label="Modos">
          <button
            type="button"
            className={`nav-pill${activeView === "menu" ? " active" : ""}`}
            aria-current={activeView === "menu" ? "page" : undefined}
            onClick={() => onNavigate("menu")}
          >
            <Home size={14} aria-hidden="true" />
            <span>{t.navHome}</span>
          </button>

          <button
            type="button"
            className={`nav-pill${activeView === "upload" ? " active" : ""}`}
            aria-current={activeView === "upload" ? "page" : undefined}
            onClick={() => onNavigate("upload")}
          >
            <Upload size={14} aria-hidden="true" />
            <span>{t.navUpload}</span>
          </button>

          <button
            type="button"
            className={`nav-pill${activeView === "library" ? " active" : ""}`}
            aria-current={activeView === "library" ? "page" : undefined}
            onClick={() => onNavigate("library")}
          >
            <Library size={14} aria-hidden="true" />
            <span>{t.navLibrary}</span>
            {songsCount > 0 && <span className="nav-count tabular">{songsCount}</span>}
          </button>

          <button
            type="button"
            className={`nav-pill${activeView === "tutor" ? " active" : ""}`}
            aria-current={activeView === "tutor" ? "page" : undefined}
            onClick={() => onNavigate("tutor")}
          >
            <MessageSquareText size={14} aria-hidden="true" />
            <span>{t.navTutor}</span>
          </button>

          {hasActiveSong && (
            <button
              type="button"
              className={`nav-pill${activeView === "studio" ? " active" : ""}`}
              aria-current={activeView === "studio" ? "page" : undefined}
              onClick={() => onNavigate("studio")}
            >
              <Music2 size={14} aria-hidden="true" />
              <span>{t.navStudio}</span>
            </button>
          )}
        </nav>
      </div>

      <div className="topbar-right">
        <div className="locale-switch" role="group" aria-label={t.languageLabel}>
          <button
            type="button"
            className={`locale-btn${locale === "es" ? " active" : ""}`}
            aria-pressed={locale === "es"}
            onClick={() => setLocale("es")}
          >
            ES
          </button>
          <button
            type="button"
            className={`locale-btn${locale === "en" ? " active" : ""}`}
            aria-pressed={locale === "en"}
            onClick={() => setLocale("en")}
          >
            EN
          </button>
        </div>

        <button
          type="button"
          className="settings-btn"
          aria-haspopup="dialog"
          onClick={onOpenSettings}
        >
          <Settings size={15} aria-hidden="true" />
          <span>
            {t.settings}
            {connection.mode === "remote" ? " · Remoto" : ""}
          </span>
          <span className={statusClass} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
