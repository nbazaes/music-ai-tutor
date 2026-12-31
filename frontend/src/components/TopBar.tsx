import type { ChangeEvent } from "react";
import type { HealthResponse, SongSummary } from "../api/types";

interface TopBarProps {
  songs: SongSummary[];
  selectedSongId: string | null;
  health: HealthResponse | null;
  healthError: boolean;
  onSelectSong: (songId: string) => void;
  onUploadFile: (file: File) => void;
  onDeleteSong: (songId: string) => void;
}

export function TopBar({
  songs,
  selectedSongId,
  health,
  healthError,
  onSelectSong,
  onUploadFile,
  onDeleteSong,
}: TopBarProps) {
  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    event.target.value = "";
  }

  let badgeClass = "badge";
  let badgeText = "Verificando backend…";
  if (healthError) {
    badgeClass = "badge badge-warn";
    badgeText = "Backend desconectado";
  } else if (health) {
    if (health.gemini_configured) {
      badgeClass = "badge badge-ok";
      badgeText = `Gemini: ${health.model}`;
    } else {
      badgeClass = "badge badge-warn";
      badgeText = "Falta GEMINI_API_KEY";
    }
  }

  return (
    <header className="topbar">
      <div>
        <h1 className="topbar-title">Music AI Tutor</h1>
      </div>

      <div className="topbar-controls">
        <select
          aria-label="Canciones analizadas"
          value={selectedSongId ?? ""}
          onChange={(e) => {
            if (e.target.value) onSelectSong(e.target.value);
          }}
        >
          <option value="">Seleccionar canción guardada…</option>
          {songs.map((song) => {
            const meta =
              song.status === "ready" && song.key && song.bpm !== null
                ? ` (${song.key}, ${Math.round(song.bpm)} BPM)`
                : ` [${song.status}]`;
            return (
              <option key={song.song_id} value={song.song_id}>
                {song.filename}
                {meta}
              </option>
            );
          })}
        </select>

        <label className="upload-label">
          Subir audio
          <input
            type="file"
            accept=".mp3,.wav,.flac,.ogg,.m4a,.aac,.opus,audio/*"
            hidden
            onChange={handleFileChange}
          />
        </label>

        {selectedSongId && (
          <button
            type="button"
            onClick={() => onDeleteSong(selectedSongId)}
            title="Eliminar canción guardada"
          >
            Eliminar
          </button>
        )}

        <span className={badgeClass}>{badgeText}</span>
      </div>
    </header>
  );
}
