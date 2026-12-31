import { useMemo, useState, type FormEvent } from "react";
import { ArrowRight, FolderPlus, Music2, Search, Trash2, Upload, X } from "lucide-react";
import type {
  CompositionProject,
  CreateProjectRequest,
  SongCategory,
  SongSummary,
  UpdateSongMetaRequest,
} from "../api/types";
import { useI18n } from "../i18n/I18nContext";

interface LibraryViewProps {
  songs: SongSummary[];
  projects: CompositionProject[];
  selectedSongId: string | null;
  onOpenSong: (songId: string) => void;
  onDeleteSong: (songId: string) => void;
  onUpdateSongMeta: (songId: string, payload: UpdateSongMetaRequest) => Promise<void>;
  onCreateProject: (payload: CreateProjectRequest) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onGoToUpload: () => void;
}

type CategoryFilter = "all" | SongCategory;

function formatDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function LibraryView({
  songs,
  projects,
  selectedSongId,
  onOpenSong,
  onDeleteSong,
  onUpdateSongMeta,
  onCreateProject,
  onDeleteProject,
  onGoToUpload,
}: LibraryViewProps) {
  const { t } = useI18n();
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [query, setQuery] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const [showNewProject, setShowNewProject] = useState(false);
  const [projName, setProjName] = useState("");
  const [projGoal, setProjGoal] = useState("");
  const [creatingProj, setCreatingProj] = useState(false);

  const ownCount = useMemo(
    () => songs.filter((s) => s.category === "own").length,
    [songs],
  );
  const refCount = useMemo(
    () => songs.filter((s) => (s.category ?? "reference") === "reference").length,
    [songs],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return songs.filter((song) => {
      const songCat: SongCategory = song.category ?? "reference";
      if (categoryFilter !== "all" && songCat !== categoryFilter) return false;
      if (projectFilter && song.project_id !== projectFilter) return false;
      if (!q) return true;
      const nameMatch = song.filename.toLowerCase().includes(q);
      const keyMatch = (song.key ?? "").toLowerCase().includes(q);
      return nameMatch || keyMatch;
    });
  }, [categoryFilter, projectFilter, query, songs]);

  function getStatusLabel(status: SongSummary["status"]): string {
    if (status === "ready") return t.libraryStatusReady;
    if (status === "running") return t.libraryStatusRunning;
    if (status === "queued") return t.libraryStatusQueued;
    return t.libraryStatusError;
  }

  async function handleCreateProjectSubmit(event: FormEvent) {
    event.preventDefault();
    if (!projName.trim()) return;
    setCreatingProj(true);
    try {
      await onCreateProject({ name: projName.trim(), goal: projGoal.trim() });
      setProjName("");
      setProjGoal("");
      setShowNewProject(false);
    } finally {
      setCreatingProj(false);
    }
  }

  return (
    <section className="mode-shell">
      <div className="mode-header">
        <div>
          <h2 className="mode-title">{t.libraryTitle}</h2>
          <p className="mode-subtitle">{t.librarySubtitle}</p>
        </div>

        <div className="library-header-actions">
          <button
            type="button"
            className="btn-secondary-sm"
            onClick={() => setShowNewProject((prev) => !prev)}
          >
            <FolderPlus size={15} aria-hidden="true" />
            <span>{t.projectNewBtn}</span>
          </button>
          <button type="button" className="btn-primary" onClick={onGoToUpload}>
            <Upload size={15} aria-hidden="true" />
            <span>{t.uploadAudio}</span>
          </button>
        </div>
      </div>

      {showNewProject && (
        <form className="surface-card project-form" onSubmit={handleCreateProjectSubmit}>
          <input
            type="text"
            className="bar-edit-input"
            value={projName}
            placeholder={t.projectNamePlaceholder}
            autoFocus
            disabled={creatingProj}
            onChange={(e) => setProjName(e.target.value)}
          />
          <input
            type="text"
            className="bar-edit-input"
            value={projGoal}
            placeholder={t.projectGoalPlaceholder}
            disabled={creatingProj}
            onChange={(e) => setProjGoal(e.target.value)}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={creatingProj || !projName.trim()}
          >
            {t.projectCreate}
          </button>
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => setShowNewProject(false)}
          >
            {t.cancel}
          </button>
        </form>
      )}

      {projects.length > 0 && (
        <div className="projects-bar">
          <button
            type="button"
            className={`section-pill${projectFilter === "" ? " active" : ""}`}
            onClick={() => setProjectFilter("")}
          >
            {t.projectAllFilter}
          </button>
          {projects.map((proj) => (
            <div key={proj.project_id} className="project-pill-group">
              <button
                type="button"
                className={`section-pill${projectFilter === proj.project_id ? " active" : ""}`}
                onClick={() =>
                  setProjectFilter((prev) => (prev === proj.project_id ? "" : proj.project_id))
                }
                title={proj.goal || proj.name}
              >
                {proj.name}
              </button>
              <button
                type="button"
                className="project-pill-del"
                aria-label={`${t.projectDelete}: ${proj.name}`}
                title={t.projectDelete}
                onClick={() => {
                  if (projectFilter === proj.project_id) setProjectFilter("");
                  void onDeleteProject(proj.project_id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="library-toolbar">
        <div className="category-tabs" role="tablist" aria-label={t.uploadCategoryLabel}>
          <button
            type="button"
            role="tab"
            aria-selected={categoryFilter === "all"}
            className={`category-tab${categoryFilter === "all" ? " active" : ""}`}
            onClick={() => setCategoryFilter("all")}
          >
            <span>{t.categoryAll}</span>
            <span className="tab-count tabular">{songs.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={categoryFilter === "own"}
            className={`category-tab${categoryFilter === "own" ? " active" : ""}`}
            onClick={() => setCategoryFilter("own")}
          >
            <span>{t.categoryOwn}</span>
            <span className="tab-count tabular">{ownCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={categoryFilter === "reference"}
            className={`category-tab${categoryFilter === "reference" ? " active" : ""}`}
            onClick={() => setCategoryFilter("reference")}
          >
            <span>{t.categoryReference}</span>
            <span className="tab-count tabular">{refCount}</span>
          </button>
        </div>

        <div className="library-search-wrap">
          <Search size={16} className="library-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="library-search-input"
            value={query}
            placeholder={t.librarySearchPlaceholder}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {songs.length === 0 ? (
        <div className="surface-card empty-studio">
          <span className="empty-icon-wrap" aria-hidden="true">
            <Music2 size={26} />
          </span>
          <h2>{t.libraryEmptyTitle}</h2>
          <p>{t.libraryEmptyBody}</p>
          <button type="button" className="btn-primary" onClick={onGoToUpload}>
            <Upload size={16} aria-hidden="true" />
            <span>{t.emptyCta}</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-card library-no-matches">{t.libraryNoMatches}</div>
      ) : (
        <div className="library-list">
          {filtered.map((song) => {
            const durationText = formatDuration(song.duration);
            const isConfirming = confirmId === song.song_id;
            const isCurrent = selectedSongId === song.song_id;
            const songCategory: SongCategory = song.category ?? "reference";

            return (
              <article
                key={song.song_id}
                className={`surface-card library-row${isCurrent ? " current" : ""}`}
              >
                <div className="library-row-main">
                  <span className="library-row-icon" aria-hidden="true">
                    <Music2 size={18} />
                  </span>
                  <div className="library-row-info">
                    <h3 className="library-row-title">{song.filename}</h3>
                    <div className="meta-chips">
                      <span className={`library-status-pill ${song.status}`}>
                        {getStatusLabel(song.status)}
                      </span>
                      <button
                        type="button"
                        className={`category-pill ${songCategory}`}
                        title={t.uploadCategoryLabel}
                        onClick={() =>
                          void onUpdateSongMeta(song.song_id, {
                            category: songCategory === "own" ? "reference" : "own",
                          })
                        }
                      >
                        {songCategory === "own"
                          ? t.categoryOwnSingular
                          : t.categoryReferenceSingular}
                      </button>
                      {projects.length > 0 && (
                        <select
                          className="mini-project-select"
                          aria-label={t.uploadProjectLabel}
                          value={song.project_id ?? ""}
                          onChange={(e) =>
                            void onUpdateSongMeta(song.song_id, {
                              project_id: e.target.value || null,
                            })
                          }
                        >
                          <option value="">{t.projectNone}</option>
                          {projects.map((p) => (
                            <option key={p.project_id} value={p.project_id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {song.key && <span className="meta-chip">{song.key}</span>}
                      {song.bpm !== null && (
                        <span className="meta-chip tabular">
                          {Math.round(song.bpm)} BPM
                        </span>
                      )}
                      {song.bars_count !== null && (
                        <span className="meta-chip tabular">
                          {t.barsCount(song.bars_count)}
                        </span>
                      )}
                      {durationText && (
                        <span className="meta-chip tabular">{durationText}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="library-row-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => onOpenSong(song.song_id)}
                  >
                    <span>{t.libraryOpen}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>

                  {!isConfirming ? (
                    <button
                      type="button"
                      className="transport-icon-btn"
                      aria-label={t.deleteSong}
                      title={t.deleteSong}
                      onClick={() => setConfirmId(song.song_id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  ) : (
                    <div className="settings-delete-row">
                      <button
                        type="button"
                        className="btn-danger-outline"
                        onClick={() => {
                          setConfirmId(null);
                          onDeleteSong(song.song_id);
                        }}
                      >
                        {t.confirmDelete}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        onClick={() => setConfirmId(null)}
                      >
                        {t.cancel}
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
