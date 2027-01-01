export type ChordBackend = "cqt" | "chordino" | "auto";
export type JobState = "queued" | "running" | "ready" | "error";
export type SongCategory = "reference" | "own";
export type AnalysisProfile = "fast" | "max";
export type DeviceMode = "auto" | "cuda" | "cpu";
export type ProcessingMode = "local" | "remote";
export type LLMProvider =
  | "gemini"
  | "anthropic"
  | "openai"
  | "openrouter"
  | "deepseek"
  | "openai_compatible";

export interface ConnectionConfig {
  mode: ProcessingMode;
  remoteUrl: string;
}

export interface ProviderPublicInfo {
  id: LLMProvider;
  label: string;
  default_model: string;
  suggested_models: string[];
  env_var: string;
  default_base_url: string | null;
  requires_base_url: boolean;
  has_api_key: boolean;
  key_source: "stored" | "env" | "none";
  key_hint: string | null;
}

export interface PublicSettings {
  analysis_profile: AnalysisProfile;
  device: DeviceMode;
  detected_device: "cuda" | "cpu";
  gpu_name: string | null;
  llm_provider: LLMProvider;
  llm_model: string;
  llm_base_url: string | null;
  providers: ProviderPublicInfo[];
}

export interface SettingsUpdate {
  analysis_profile?: AnalysisProfile;
  device?: DeviceMode;
  llm_provider?: LLMProvider;
  llm_model?: string;
  llm_base_url?: string | null;
  api_key?: string;
  api_key_provider?: LLMProvider;
  clear_api_key?: boolean;
}

export interface HealthResponse {
  status: string;
  version: string;
  model: string;
  gemini_configured: boolean;
  provider?: string;
  llm_configured?: boolean;
  analysis_profile?: AnalysisProfile;
  device?: DeviceMode;
  detected_device?: "cuda" | "cpu";
  gpu_name?: string | null;
  storage_backend?: "local" | "mongodb";
}

export interface CompositionProject {
  project_id: string;
  name: string;
  description: string;
  goal: string;
  target_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateProjectRequest {
  name: string;
  description?: string;
  goal?: string;
  target_key?: string | null;
}

export interface UpdateSongMetaRequest {
  category?: SongCategory;
  project_id?: string | null;
}

export interface JobStatus {
  song_id: string;
  filename: string;
  status: JobState;
  progress: string;
  progress_pct?: number;
  stage?: string | null;
  error: string | null;
  category: SongCategory;
  project_id: string | null;
}

export interface SongSummary extends JobStatus {
  bpm: number | null;
  key: string | null;
  bars_count: number | null;
  duration: number | null;
}

export interface NoteEvent {
  pitch_midi: number;
  pitch_name: string;
  pitch_class: string;
  start: number;
  end: number;
  duration: number;
  amplitude: number;
  source: "bass" | "other";
}

export interface ChordCandidate {
  chord: string;
  root: string;
  quality: string;
  score: number;
}

export interface SectionSegment {
  label: string;
  start: number;
  end: number;
}

export interface KeyCandidate {
  key: string;
  tonic: string;
  mode: "major" | "minor";
  confidence: number;
}

export interface KeyEstimate {
  key: string;
  tonic: string;
  mode: "major" | "minor";
  confidence: number;
  relative_key: string;
  candidates: KeyCandidate[];
  ambiguous_relative: boolean;
  user_override: boolean;
}

export type StemName = "vocals" | "bass" | "drums" | "other";
export type ExportFormat = "midi" | "chordpro" | "txt" | "json";

export interface StemsResponse {
  available: boolean;
  stems: StemName[];
}

export interface SubBarChord {
  start: number;
  end: number;
  chord: string;
  chord_candidates: ChordCandidate[];
  bass_notes: string[];
  detected_notes: string[];
  confidence: number;
  uncertain: boolean;
  roman_numeral?: string | null;
}

export interface BarAnalysis {
  bar: number;
  start: number;
  end: number;
  beats_in_bar: number;
  local_bpm: number;
  section: string;
  bass_notes: string[];
  bass_events: NoteEvent[];
  detected_notes: string[];
  note_events: NoteEvent[];
  chords: SubBarChord[];
  chord_candidates: ChordCandidate[];
  selected_chord: string;
  confidence: number;
  uncertain: boolean;
  user_chord: string | null;
  roman_numeral?: string | null;
}

export interface SongAnalysis {
  song_id: string;
  filename: string;
  duration: number;
  bpm: number;
  beats: number[];
  downbeats: number[];
  key: KeyEstimate;
  sections: SectionSegment[];
  bars: BarAnalysis[];
  metadata: Record<string, unknown>;
}

export interface ChatMessage {
  role: "user" | "model";
  content: string;
}

export interface UiChatMessage {
  role: "user" | "model" | "error";
  content: string;
}

export interface ChatRequest {
  question: string;
  start_bar?: number | null;
  end_bar?: number | null;
  history?: ChatMessage[];
  override_key?: string | null;
}

export interface GeneralChatRequest {
  question: string;
  history?: ChatMessage[];
  project_id?: string | null;
  include_own_songs?: boolean;
  reference_song_ids?: string[];
}

export interface TutorResponse {
  answer: string;
  model: string;
  bar_range: [number, number] | null;
  uncertain_bars: number[];
}

export interface ChatHistoryResponse {
  scope_id: string;
  messages: ChatMessage[];
}
