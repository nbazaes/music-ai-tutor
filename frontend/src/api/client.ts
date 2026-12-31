import type {
  ChatRequest,
  ChordBackend,
  HealthResponse,
  JobStatus,
  SongAnalysis,
  SongSummary,
  TutorResponse,
} from "./types";

const RAW_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
export const API_BASE_URL = RAW_BASE_URL.replace(/\/+$/, "");
const API_V1 = `${API_BASE_URL}/api/v1`;

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_V1}${path}`, init);
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const detail =
      parsed && typeof parsed === "object" && "detail" in parsed && typeof parsed.detail === "string"
        ? parsed.detail
        : `Error HTTP ${response.status} (${response.statusText || "solicitud fallida"})`;
    throw new ApiError(response.status, detail);
  }

  return parsed as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function listSongs(): Promise<SongSummary[]> {
  return requestJson<SongSummary[]>("/songs");
}

export function uploadSong(
  file: File,
  options?: { chordBackend?: ChordBackend; overrideKey?: string | null },
): Promise<JobStatus> {
  const formData = new FormData();
  formData.append("file", file);
  if (options?.chordBackend) {
    formData.append("chord_backend", options.chordBackend);
  }
  if (options?.overrideKey) {
    formData.append("override_key", options.overrideKey);
  }
  return requestJson<JobStatus>("/songs", {
    method: "POST",
    body: formData,
  });
}

export function getSongStatus(songId: string): Promise<JobStatus> {
  return requestJson<JobStatus>(`/songs/${encodeURIComponent(songId)}/status`);
}

export function getSongAnalysis(songId: string): Promise<SongAnalysis> {
  return requestJson<SongAnalysis>(`/songs/${encodeURIComponent(songId)}`);
}

export async function deleteSong(songId: string): Promise<void> {
  const response = await fetch(`${API_V1}/songs/${encodeURIComponent(songId)}`, {
    method: "DELETE",
  });
  if (!response.ok && response.status !== 204) {
    throw new ApiError(response.status, `No se pudo eliminar la canción (${response.status})`);
  }
}

export function getSongAudioUrl(songId: string): string {
  return `${API_V1}/songs/${encodeURIComponent(songId)}/audio`;
}

export function updateBarChord(
  songId: string,
  barNumber: number,
  userChord: string | null,
): Promise<SongAnalysis> {
  return requestJson<SongAnalysis>(`/songs/${encodeURIComponent(songId)}/bars/${barNumber}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_chord: userChord }),
  });
}

export function updateSongKey(songId: string, key: string): Promise<SongAnalysis> {
  return requestJson<SongAnalysis>(`/songs/${encodeURIComponent(songId)}/key`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
}

export function sendChatMessage(songId: string, payload: ChatRequest): Promise<TutorResponse> {
  return requestJson<TutorResponse>(`/songs/${encodeURIComponent(songId)}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
