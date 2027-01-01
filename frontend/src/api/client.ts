import type {
  AnalysisProfile,
  ChatHistoryResponse,
  ChatRequest,
  ChordBackend,
  CompositionProject,
  ConnectionConfig,
  CreateProjectRequest,
  ExportFormat,
  GeneralChatRequest,
  HealthResponse,
  JobStatus,
  PublicSettings,
  SettingsUpdate,
  SongAnalysis,
  SongCategory,
  SongSummary,
  StemName,
  StemsResponse,
  TutorResponse,
  UpdateSongMetaRequest,
} from "./types";

const RAW_LOCAL_URL = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
export const DEFAULT_LOCAL_API_URL = RAW_LOCAL_URL.replace(/\/+$/, "");

const CONNECTION_STORAGE_KEY = "music_tutor_connection_v1";

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_LOCAL_API_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function getConnectionConfig(): ConnectionConfig {
  try {
    const raw = window.localStorage.getItem(CONNECTION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ConnectionConfig>;
      const mode = parsed.mode === "remote" ? "remote" : "local";
      const remoteUrl = typeof parsed.remoteUrl === "string" ? parsed.remoteUrl : "";
      return { mode, remoteUrl };
    }
  } catch {
    // ignore storage errors
  }
  return { mode: "local", remoteUrl: "" };
}

export function setConnectionConfig(config: ConnectionConfig): ConnectionConfig {
  const clean: ConnectionConfig = {
    mode: config.mode === "remote" ? "remote" : "local",
    remoteUrl: config.remoteUrl.trim().replace(/\/+$/, ""),
  };
  try {
    window.localStorage.setItem(CONNECTION_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
  return clean;
}

export function getApiBaseUrl(): string {
  const cfg = getConnectionConfig();
  if (cfg.mode === "remote" && cfg.remoteUrl.trim()) {
    return normalizeBaseUrl(cfg.remoteUrl);
  }
  return DEFAULT_LOCAL_API_URL;
}

function getApiV1(baseUrl?: string): string {
  const resolved = baseUrl ? normalizeBaseUrl(baseUrl) : getApiBaseUrl();
  return `${resolved}/api/v1`;
}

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

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  baseUrlOverride?: string,
): Promise<T> {
  const response = await fetch(`${getApiV1(baseUrlOverride)}${path}`, init);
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

export function getHealth(baseUrlOverride?: string): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health", undefined, baseUrlOverride);
}

export function getSettings(baseUrlOverride?: string): Promise<PublicSettings> {
  return requestJson<PublicSettings>("/settings", undefined, baseUrlOverride);
}

export function updateSettings(
  payload: SettingsUpdate,
  baseUrlOverride?: string,
): Promise<PublicSettings> {
  return requestJson<PublicSettings>(
    "/settings",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    baseUrlOverride,
  );
}

export function listSongs(): Promise<SongSummary[]> {
  return requestJson<SongSummary[]>("/songs");
}

export function uploadSong(
  file: File,
  options?: {
    chordBackend?: ChordBackend;
    overrideKey?: string | null;
    profile?: AnalysisProfile;
    category?: SongCategory;
    projectId?: string | null;
  },
): Promise<JobStatus> {
  const formData = new FormData();
  formData.append("file", file);
  if (options?.chordBackend) {
    formData.append("chord_backend", options.chordBackend);
  }
  if (options?.overrideKey) {
    formData.append("override_key", options.overrideKey);
  }
  if (options?.profile) {
    formData.append("profile", options.profile);
  }
  if (options?.category) {
    formData.append("category", options.category);
  }
  if (options?.projectId) {
    formData.append("project_id", options.projectId);
  }
  return requestJson<JobStatus>("/songs", {
    method: "POST",
    body: formData,
  });
}

export function updateSongMeta(
  songId: string,
  payload: UpdateSongMetaRequest,
): Promise<SongSummary> {
  return requestJson<SongSummary>(`/songs/${encodeURIComponent(songId)}/meta`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function listProjects(): Promise<CompositionProject[]> {
  return requestJson<CompositionProject[]>("/projects");
}

export function createProject(payload: CreateProjectRequest): Promise<CompositionProject> {
  return requestJson<CompositionProject>("/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function deleteProject(projectId: string): Promise<void> {
  const response = await fetch(`${getApiV1()}/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
  if (!response.ok && response.status !== 204) {
    throw new ApiError(response.status, `No se pudo eliminar el proyecto (${response.status})`);
  }
}

export function getSongStatus(songId: string): Promise<JobStatus> {
  return requestJson<JobStatus>(`/songs/${encodeURIComponent(songId)}/status`);
}

export function getSongAnalysis(songId: string): Promise<SongAnalysis> {
  return requestJson<SongAnalysis>(`/songs/${encodeURIComponent(songId)}`);
}

export async function deleteSong(songId: string): Promise<void> {
  const response = await fetch(`${getApiV1()}/songs/${encodeURIComponent(songId)}`, {
    method: "DELETE",
  });
  if (!response.ok && response.status !== 204) {
    throw new ApiError(response.status, `No se pudo eliminar la canción (${response.status})`);
  }
}

export function getSongAudioUrl(songId: string): string {
  return `${getApiV1()}/songs/${encodeURIComponent(songId)}/audio`;
}

export function getSongStems(songId: string): Promise<StemsResponse> {
  return requestJson<StemsResponse>(`/songs/${encodeURIComponent(songId)}/stems`);
}

export function getSongStemUrl(songId: string, stem: StemName): string {
  return `${getApiV1()}/songs/${encodeURIComponent(songId)}/stems/${encodeURIComponent(stem)}`;
}

export function getSongExportUrl(songId: string, format: ExportFormat): string {
  return `${getApiV1()}/songs/${encodeURIComponent(songId)}/export?format=${encodeURIComponent(format)}`;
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

export function getSongChatHistory(songId: string): Promise<ChatHistoryResponse> {
  return requestJson<ChatHistoryResponse>(`/songs/${encodeURIComponent(songId)}/chat/history`);
}

export async function clearSongChatHistory(songId: string): Promise<void> {
  await fetch(`${getApiV1()}/songs/${encodeURIComponent(songId)}/chat/history`, {
    method: "DELETE",
  });
}

export function getGeneralChatHistory(projectId?: string | null): Promise<ChatHistoryResponse> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
  return requestJson<ChatHistoryResponse>(`/chat/history${qs}`);
}

export async function clearGeneralChatHistory(projectId?: string | null): Promise<void> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
  await fetch(`${getApiV1()}/chat/history${qs}`, {
    method: "DELETE",
  });
}

export function sendGeneralChatMessage(payload: GeneralChatRequest): Promise<TutorResponse> {
  return requestJson<TutorResponse>("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function streamSsePost(
  path: string,
  payload: unknown,
  onDelta: (text: string) => void,
): Promise<void> {
  const response = await fetch(`${getApiV1()}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let detail = `Error HTTP ${response.status} (${response.statusText || "solicitud fallida"})`;
    try {
      const parsed = (await response.json()) as { detail?: unknown };
      if (typeof parsed?.detail === "string") detail = parsed.detail;
    } catch {
      // keep default detail
    }
    throw new ApiError(response.status, detail);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new ApiError(502, "El navegador no soporta streaming de respuesta.");
  }

  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return;
    const jsonStr = line.slice(5).trim();
    if (!jsonStr) return;
    let evt: { type?: string; text?: string; detail?: string };
    try {
      evt = JSON.parse(jsonStr) as { type?: string; text?: string; detail?: string };
    } catch {
      return;
    }
    if (evt.type === "delta" && typeof evt.text === "string" && evt.text) {
      onDelta(evt.text);
    } else if (evt.type === "error") {
      throw new ApiError(502, evt.detail || "Error durante el streaming de la IA.");
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      processLine(line);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split(/\r?\n/)) {
      processLine(line);
    }
  }
}

export function streamChatMessage(
  songId: string,
  payload: ChatRequest,
  onDelta: (text: string) => void,
): Promise<void> {
  return streamSsePost(`/songs/${encodeURIComponent(songId)}/chat/stream`, payload, onDelta);
}

export function streamGeneralChatMessage(
  payload: GeneralChatRequest,
  onDelta: (text: string) => void,
): Promise<void> {
  return streamSsePost("/chat/stream", payload, onDelta);
}
