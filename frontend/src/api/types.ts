export type ChordBackend = "cqt" | "chordino" | "auto";
export type JobState = "queued" | "running" | "ready" | "error";

export interface HealthResponse {
  status: string;
  version: string;
  model: string;
  gemini_configured: boolean;
}

export interface JobStatus {
  song_id: string;
  filename: string;
  status: JobState;
  progress: string;
  error: string | null;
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

export interface SubBarChord {
  start: number;
  end: number;
  chord: string;
  chord_candidates: ChordCandidate[];
  bass_notes: string[];
  detected_notes: string[];
  confidence: number;
  uncertain: boolean;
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

export interface TutorResponse {
  answer: string;
  model: string;
  bar_range: [number, number] | null;
  uncertain_bars: number[];
}
