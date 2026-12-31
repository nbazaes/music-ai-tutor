import type { ChangeEvent } from "react";
import { ChevronDown, Settings, Upload } from "lucide-react";
import type { ConnectionConfig, HealthResponse, SongSummary } from "../api/types";
import { useI18n } from "../i18n/I18nContext";

interface TopBarProps {
  songs: SongSummary[];
  selectedSongId: string | null;
  health: HealthResponse | null;
  healthError: boolean;
  connection: ConnectionConfig;
  onOpenSettings: () => void;
  onSelectSong: (songId: string) => void;
  onUploadFile: (file: File) => void;
}

export function TopBar({
  songs,
  selectedSongId,
  health,
  healthError,
  connection,
  onOpenSettings,
  onSelectSong,
  onUploadFile,
}: TopBarProps) {
  const { locale, setLocale, t } = useI18n();

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    event.target.value = "";
  }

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
