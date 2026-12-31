import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ChevronDown, Settings, Trash2, Upload, X } from "lucide-react";
import type { HealthResponse, SongSummary } from "../api/types";
import { useI18n } from "../i18n/I18nContext";

interface TopBarProps {
  songs: SongSummary[];
  selectedSongId: string | null;
  health: HealthResponse | null;
  healthError: boolean;
  autoFollow: boolean;
  onToggleAutoFollow: (next: boolean) => void;
  onSelectSong: (songId: string) => void;
  onUploadFile: (file: File) => void;
  onDeleteSong: (songId: string) => void;
}

export function TopBar({
  songs,
  selectedSongId,
  health,
  healthError,
  autoFollow,
  onToggleAutoFollow,
  onSelectSong,
  onUploadFile,
  onDeleteSong,
}: TopBarProps) {
  const { locale, setLocale, t } = useI18n();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!settingsOpen) {
      setConfirmingDelete(false);
      return;
    }
    function handleOutsideClick(event: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSettingsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [settingsOpen]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    event.target.value = "";
  }

  let statusClass = "status-dot";
  let statusText: string = t.backendChecking;
  if (healthError) {
    statusClass = "status-dot error";
    statusText = t.backendDisconnected;
  } else if (health) {
    if (health.gemini_configured) {
      statusClass = "status-dot ok";
      statusText = t.geminiReady;
    } else {
      statusClass = "status-dot warn";
      statusText = t.geminiMissingKey;
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="9" width="2.8" height="6" rx="1.4" fill="currentColor" />
              <rect x="8.2" y="5" width="2.8" height="14" rx="1.4" fill="currentColor" />
              <rect x="13.4" y="3" width="2.8" height="18" rx="1.4" fill="currentColor" />
              <rect x="18.6" y="7" width="2.8" height="10" rx="1.4" fill="currentColor" />
            </svg>
          </span>
          <h1 className="brand-title">{t.appTitle}</h1>
        </div>

        <div className="song-select-wrap">
          <select
            className="song-select"
            aria-label={t.selectSavedSong}
            value={selectedSongId ?? ""}
            onChange={(e) => {
              if (e.target.value) onSelectSong(e.target.value);
            }}
          >
            <option value="">{t.selectSavedSong}</option>
            {songs.map((song) => {
              const meta =
                song.status === "ready" && song.key && song.bpm !== null
                  ? ` (${song.key} · ${Math.round(song.bpm)} BPM)`
                  : ` [${song.status}]`;
              return (
                <option key={song.song_id} value={song.song_id}>
                  {song.filename}
                  {meta}
                </option>
              );
            })}
          </select>
          <ChevronDown size={15} className="song-select-chevron" aria-hidden="true" />
        </div>
      </div>

      <div className="topbar-right">
        <label className="upload-btn">
          <Upload size={15} aria-hidden="true" />
          <span>{t.uploadAudio}</span>
          <input
            type="file"
            accept=".mp3,.wav,.flac,.ogg,.m4a,.aac,.opus,audio/*"
            hidden
            onChange={handleFileChange}
          />
        </label>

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

        <div className="settings-anchor" ref={popoverRef}>
          <button
            type="button"
            className="settings-btn"
            aria-expanded={settingsOpen}
            aria-haspopup="dialog"
            onClick={() => setSettingsOpen((prev) => !prev)}
          >
            <Settings size={15} aria-hidden="true" />
            <span>{t.settings}</span>
            <span className={statusClass} aria-hidden="true" />
          </button>

          {settingsOpen && (
            <div className="settings-popover" role="dialog" aria-label={t.settingsTitle}>
              <div className="settings-popover-header">
                <h2 className="settings-popover-title">{t.settingsTitle}</h2>
                <button
                  type="button"
                  className="transport-icon-btn"
                  aria-label={t.closeDetail}
                  onClick={() => setSettingsOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="settings-section">
                <span className="settings-label">{t.backendStatus}</span>
                <div className="settings-status-row">
                  <span className="settings-status-main">
                    <span className={statusClass} aria-hidden="true" />
                    {statusText}
                  </span>
                  {health?.model && (
                    <span className="settings-model tabular">{health.model}</span>
                  )}
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-toggle-row">
                  <div>
                    <span className="settings-toggle-text">{t.autoFollowLabel}</span>
                    <span className="settings-toggle-desc">{t.autoFollowDesc}</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoFollow}
                    aria-label={t.autoFollowLabel}
                    className="switch-btn"
                    onClick={() => onToggleAutoFollow(!autoFollow)}
                  >
                    <span className="switch-thumb" />
                  </button>
                </div>
              </div>

              {selectedSongId && (
                <div className="settings-section">
                  <span className="settings-label">{t.dangerZone}</span>
                  <div className="settings-delete-row">
                    {!confirmingDelete ? (
                      <button
                        type="button"
                        className="btn-danger-outline"
                        onClick={() => setConfirmingDelete(true)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>{t.deleteSong}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn-danger-outline"
                          onClick={() => {
                            onDeleteSong(selectedSongId);
                            setSettingsOpen(false);
                          }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>{t.confirmDelete}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-ghost-sm"
                          onClick={() => setConfirmingDelete(false)}
                        >
                          {t.cancel}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
