import { ArrowRight, Library, MessageSquareText, Music2, Upload } from "lucide-react";
import type { SongSummary } from "../api/types";
import { useI18n } from "../i18n/I18nContext";

export type AppView = "menu" | "upload" | "library" | "tutor" | "studio";

interface EntryMenuProps {
  songs: SongSummary[];
  onNavigate: (view: AppView) => void;
  onOpenSong: (songId: string) => void;
}

export function EntryMenu({ songs, onNavigate, onOpenSong }: EntryMenuProps) {
  const { t } = useI18n();
  const readySongs = songs.filter((s) => s.status === "ready");
  const recentSongs = readySongs.slice(0, 3);

  return (
    <section className="entry-shell">
      <div className="entry-header">
        <h2 className="entry-title">{t.menuTitle}</h2>
        <p className="entry-subtitle">{t.menuSubtitle}</p>
      </div>

      <div className="entry-grid">
        <button
          type="button"
          className="surface-card entry-mode-card"
          onClick={() => onNavigate("upload")}
        >
          <div className="entry-mode-top">
            <span className="entry-mode-icon brass" aria-hidden="true">
              <Upload size={22} />
            </span>
          </div>
          <div className="entry-mode-body">
            <h3>{t.menuUploadTitle}</h3>
            <p>{t.menuUploadDesc}</p>
          </div>
          <div className="entry-mode-footer">
            <span className="entry-mode-cta">
              {t.menuUploadAction}
              <ArrowRight size={15} aria-hidden="true" />
            </span>
          </div>
        </button>

        <button
          type="button"
          className="surface-card entry-mode-card"
          onClick={() => onNavigate("library")}
        >
          <div className="entry-mode-top">
            <span className="entry-mode-icon sage" aria-hidden="true">
              <Library size={22} />
            </span>
            <span className="meta-chip tabular">
              {songs.length > 0 ? t.menuLibraryCount(songs.length) : t.menuLibraryEmpty}
            </span>
          </div>
          <div className="entry-mode-body">
            <h3>{t.menuLibraryTitle}</h3>
            <p>{t.menuLibraryDesc}</p>
          </div>
          <div className="entry-mode-footer">
            <span className="entry-mode-cta">
              {t.menuLibraryAction}
              <ArrowRight size={15} aria-hidden="true" />
            </span>
          </div>
        </button>

        <button
          type="button"
          className="surface-card entry-mode-card"
          onClick={() => onNavigate("tutor")}
        >
          <div className="entry-mode-top">
            <span className="entry-mode-icon plum" aria-hidden="true">
              <MessageSquareText size={22} />
            </span>
          </div>
          <div className="entry-mode-body">
            <h3>{t.menuTutorTitle}</h3>
            <p>{t.menuTutorDesc}</p>
          </div>
          <div className="entry-mode-footer">
            <span className="entry-mode-cta">
              {t.menuTutorAction}
              <ArrowRight size={15} aria-hidden="true" />
            </span>
          </div>
        </button>
      </div>

      {recentSongs.length > 0 && (
        <div className="entry-recent">
          <div className="entry-recent-header">
            <h3 className="entry-recent-title">{t.menuRecentTitle}</h3>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => onNavigate("library")}
            >
              {t.menuLibraryAction}
            </button>
          </div>
          <div className="entry-recent-list">
            {recentSongs.map((song) => (
              <button
                key={song.song_id}
                type="button"
                className="surface-card entry-recent-item"
                onClick={() => onOpenSong(song.song_id)}
              >
                <span className="entry-recent-icon" aria-hidden="true">
                  <Music2 size={16} />
                </span>
                <span className="entry-recent-name">{song.filename}</span>
                <span className="entry-recent-meta tabular">
                  {[
                    song.key,
                    song.bpm !== null ? `${Math.round(song.bpm)} BPM` : null,
                    song.bars_count !== null ? t.barsCount(song.bars_count) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <ArrowRight size={15} className="entry-recent-arrow" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
