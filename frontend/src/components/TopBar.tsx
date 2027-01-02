import { useEffect, useRef, useState } from "react";
import { Home, Library, Menu, MessageSquareText, Music2, Settings, Upload, X } from "lucide-react";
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
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    function handleOutsideClick(event: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handleOutsideClick);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [menuOpen]);

  let statusClass = "status-dot";
  if (healthError) {
    statusClass = "status-dot error";
  } else if (health) {
    const ready = Boolean(health.llm_configured ?? health.gemini_configured);
    statusClass = ready ? "status-dot ok" : "status-dot warn";
  }

  function handleNav(view: AppView) {
    onNavigate(view);
    setMenuOpen(false);
  }

  function handleOpenSettings() {
    setMenuOpen(false);
    onOpenSettings();
  }

  const navItems: { id: AppView; label: string; icon: typeof Home; count?: number }[] = [
    { id: "menu", label: t.navHome, icon: Home },
    { id: "upload", label: t.navUpload, icon: Upload },
    { id: "library", label: t.navLibrary, icon: Library, count: songsCount },
    { id: "tutor", label: t.navTutor, icon: MessageSquareText },
    ...(hasActiveSong ? [{ id: "studio" as AppView, label: t.navStudio, icon: Music2 }] : []),
  ];

  return (
    <header ref={headerRef} className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="brand brand-btn"
          onClick={() => handleNav("menu")}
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
          {navItems.map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              type="button"
              className={`nav-pill${activeView === id ? " active" : ""}`}
              aria-current={activeView === id ? "page" : undefined}
              onClick={() => handleNav(id)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{label}</span>
              {typeof count === "number" && count > 0 && (
                <span className="nav-count tabular">{count}</span>
              )}
            </button>
          ))}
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
          onClick={handleOpenSettings}
        >
          <Settings size={15} aria-hidden="true" />
          <span>
            {t.settings}
            {connection.mode === "remote" ? " · Remoto" : ""}
          </span>
          <span className={statusClass} aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        className={`topbar-menu-toggle${menuOpen ? " open" : ""}`}
        aria-expanded={menuOpen}
        aria-controls="mobile-nav-drawer"
        aria-label={menuOpen ? t.closeMenu : t.openMenu}
        onClick={() => setMenuOpen((prev) => !prev)}
      >
        {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
        {!menuOpen && <span className={`${statusClass} menu-toggle-dot`} aria-hidden="true" />}
      </button>

      {menuOpen && (
        <>
          <div
            className="mobile-menu-backdrop"
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
          />
          <div id="mobile-nav-drawer" className="mobile-nav-drawer">
            <nav className="mobile-nav-list" aria-label="Modos">
              {navItems.map(({ id, label, icon: Icon, count }) => (
                <button
                  key={id}
                  type="button"
                  className={`mobile-nav-item${activeView === id ? " active" : ""}`}
                  aria-current={activeView === id ? "page" : undefined}
                  onClick={() => handleNav(id)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span className="mobile-nav-label">{label}</span>
                  {typeof count === "number" && count > 0 && (
                    <span className="nav-count tabular">{count}</span>
                  )}
                </button>
              ))}
            </nav>

            <div className="mobile-nav-footer">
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
                className="settings-btn mobile-settings-btn"
                aria-haspopup="dialog"
                onClick={handleOpenSettings}
              >
                <Settings size={15} aria-hidden="true" />
                <span>
                  {t.settings}
                  {connection.mode === "remote" ? " · Remoto" : ""}
                </span>
                <span className={statusClass} aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      )}
    </header>
  );
}
