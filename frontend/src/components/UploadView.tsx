import { useState, type ChangeEvent, type DragEvent } from "react";
import { Library, Upload } from "lucide-react";
import type { AnalysisProfile, CompositionProject, SongCategory } from "../api/types";
import { ALL_KEYS } from "../constants/music";
import { useI18n } from "../i18n/I18nContext";

interface UploadViewProps {
  analysisProfile?: AnalysisProfile;
  songsCount: number;
  projects: CompositionProject[];
  onUploadFile: (
    file: File,
    options?: {
      overrideKey?: string | null;
      category?: SongCategory;
      projectId?: string | null;
    },
  ) => void;
  onGoToLibrary: () => void;
}

export function UploadView({
  analysisProfile = "max",
  songsCount,
  projects,
  onUploadFile,
  onGoToLibrary,
}: UploadViewProps) {
  const { t } = useI18n();
  const [dragging, setDragging] = useState(false);
  const [overrideKey, setOverrideKey] = useState("");
  const [category, setCategory] = useState<SongCategory>("own");
  const [projectId, setProjectId] = useState("");

  function submitFile(file: File) {
    onUploadFile(file, {
      overrideKey: overrideKey || null,
      category,
      projectId: projectId || null,
    });
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      submitFile(file);
    }
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      submitFile(file);
    }
  }

  const profileLabel = analysisProfile === "fast" ? t.profileFastTitle : t.profileMaxTitle;

  return (
    <section className="mode-shell">
      <div className="mode-header">
        <div>
          <h2 className="mode-title">{t.uploadViewTitle}</h2>
          <p className="mode-subtitle">{t.uploadViewSubtitle}</p>
        </div>

        {songsCount > 0 && (
          <button type="button" className="btn-secondary-sm" onClick={onGoToLibrary}>
            <Library size={15} aria-hidden="true" />
            <span>{t.uploadGoToLibrary}</span>
          </button>
        )}
      </div>

      <div className="surface-card upload-card">
        <div className="upload-category-row">
          <div className="upload-option-field">
            <span className="settings-label">{t.uploadCategoryLabel}</span>
            <div className="category-tabs" role="group" aria-label={t.uploadCategoryLabel}>
              <button
                type="button"
                className={`category-tab${category === "own" ? " active" : ""}`}
                aria-pressed={category === "own"}
                onClick={() => setCategory("own")}
              >
                {t.categoryOwn}
              </button>
              <button
                type="button"
                className={`category-tab${category === "reference" ? " active" : ""}`}
                aria-pressed={category === "reference"}
                onClick={() => setCategory("reference")}
              >
                {t.categoryReference}
              </button>
            </div>
          </div>

          <div className="upload-option-field">
            <label htmlFor="uploadProjectSelect" className="settings-label">
              {t.uploadProjectLabel}
            </label>
            <select
              id="uploadProjectSelect"
              className="key-select"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">{t.projectNone}</option>
              {projects.map((p) => (
                <option key={p.project_id} value={p.project_id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label
          className={`upload-dropzone${dragging ? " dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <span className="upload-drop-icon" aria-hidden="true">
            <Upload size={26} />
          </span>
          <span className="upload-drop-title">{t.uploadDropTitle}</span>
          <span className="upload-drop-sub">{t.uploadDropOr}</span>
          <span className="btn-primary">
            <Upload size={16} aria-hidden="true" />
            <span>{t.uploadAudio}</span>
          </span>
          <span className="empty-hint">{t.emptyHint}</span>
          <input
            type="file"
            accept=".mp3,.wav,.flac,.ogg,.m4a,.aac,.opus,audio/*"
            hidden
            onChange={handleFileChange}
          />
        </label>

        <div className="upload-options-row">
          <div className="upload-option-field">
            <label htmlFor="uploadOverrideKey" className="settings-label">
              {t.uploadKeyOptional}
            </label>
            <select
              id="uploadOverrideKey"
              className="key-select"
              value={overrideKey}
              onChange={(e) => setOverrideKey(e.target.value)}
            >
              <option value="">{t.uploadKeyAuto}</option>
              {ALL_KEYS.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
          </div>

          <div className="upload-profile-pill">
            <span className="settings-label">{t.uploadProfileActive}</span>
            <span className="meta-chip">{profileLabel}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
