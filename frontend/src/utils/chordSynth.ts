/**
 * Lightweight Web Audio API chord & progression synthesizer (zero dependencies).
 * Produces a warm electric-piano / Rhodes-like voicing for auditioning chords
 * in the Bar Inspector and AI Tutor suggestions without needing an MP3.
 */

const PITCH_TO_SEMITONE: Record<string, number> = {
  C: 0,
  "B#": 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  F: 5,
  "E#": 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};

let sharedCtx: AudioContext | null = null;
let activeTimers: number[] = [];

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function parseChordToMidi(chord: string, baseOctave = 4): number[] {
  const clean = chord.trim();
  if (!clean || clean === "N") return [];

  const [mainRaw, bassRaw] = clean.split("/", 2);
  const main = mainRaw.trim();
  const bassStr = bassRaw?.trim() || null;

  const match = main.match(/^([A-G][#b]?)(.*)$/);
  if (!match) return [];

  const rootSemi = PITCH_TO_SEMITONE[match[1]];
  if (rootSemi === undefined) return [];

  const suffix = match[2].trim();
  const low = suffix.toLowerCase();

  let intervals: number[];
  if (
    low === "m7b5" ||
    low === "min7b5" ||
    low === "ø" ||
    low === "ø7" ||
    low === "hdim7" ||
    low === "-7b5"
  ) {
    intervals = [0, 3, 6, 10];
  } else if (low.startsWith("dim7") || low.startsWith("°7") || low.startsWith("o7")) {
    intervals = [0, 3, 6, 9];
  } else if (low.startsWith("dim") || low.startsWith("°") || low.startsWith("o")) {
    intervals = [0, 3, 6];
  } else if (low.startsWith("aug") || low.startsWith("+")) {
    intervals = low.includes("7") ? [0, 4, 8, 10] : [0, 4, 8];
  } else if (low.startsWith("sus2")) {
    intervals = [0, 2, 7];
  } else if (low.startsWith("sus4") || low === "sus") {
    intervals = [0, 5, 7];
  } else if (low.startsWith("maj9") || suffix.startsWith("M9")) {
    intervals = [0, 4, 7, 11, 14];
  } else if (low.startsWith("maj7") || low.startsWith("Δ") || suffix.startsWith("M7")) {
    intervals = [0, 4, 7, 11];
  } else if (low.startsWith("min9") || suffix.startsWith("m9")) {
    intervals = [0, 3, 7, 10, 14];
  } else if (low.startsWith("min7") || suffix.startsWith("m7") || suffix.startsWith("-7")) {
    intervals = [0, 3, 7, 10];
  } else if (low.startsWith("min6") || suffix.startsWith("m6")) {
    intervals = [0, 3, 7, 9];
  } else if (low.startsWith("min") || suffix.startsWith("m") || suffix.startsWith("-")) {
    intervals = [0, 3, 7];
  } else if (low.startsWith("9")) {
    intervals = [0, 4, 7, 10, 14];
  } else if (low.startsWith("7")) {
    intervals = [0, 4, 7, 10];
  } else if (low.startsWith("6")) {
    intervals = [0, 4, 7, 9];
  } else if (low.startsWith("add9")) {
    intervals = [0, 4, 7, 14];
  } else if (low.startsWith("5")) {
    intervals = [0, 7];
  } else {
    intervals = [0, 4, 7];
  }

  const rootMidi = 12 * (baseOctave + 1) + rootSemi;
  const pitches = intervals.map((iv) => rootMidi + iv);

  const bassSemi = bassStr ? PITCH_TO_SEMITONE[bassStr] : rootSemi;
  if (bassSemi !== undefined) {
    const bassMidi = 12 * baseOctave + bassSemi;
    if (!pitches.includes(bassMidi)) {
      pitches.unshift(bassMidi);
    }
  }

  return Array.from(new Set(pitches))
    .filter((p) => p >= 24 && p <= 108)
    .sort((a, b) => a - b);
}

function triggerVoicing(ctx: AudioContext, midiNotes: number[], durationSec: number): void {
  if (!midiNotes.length) return;
  const now = ctx.currentTime;
  const masterGain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(2200, now);
  filter.Q.setValueAtTime(0.7, now);

  masterGain.gain.setValueAtTime(0.0001, now);
  masterGain.gain.linearRampToValueAtTime(0.28 / Math.sqrt(midiNotes.length), now + 0.025);
  masterGain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);

  filter.connect(masterGain);
  masterGain.connect(ctx.destination);

  midiNotes.forEach((midi, idx) => {
    const startOffset = idx * 0.018; // subtle human strum
    const freq = midiToFreq(midi);

    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(freq, now + startOffset);

    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 2, now + startOffset);

    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.14, now + startOffset);

    osc1.connect(filter);
    osc2.connect(overtoneGain);
    overtoneGain.connect(filter);

    osc1.start(now + startOffset);
    osc2.start(now + startOffset);
    osc1.stop(now + durationSec + 0.06);
    osc2.stop(now + durationSec + 0.06);
  });
}

export function stopProgression(): void {
  for (const id of activeTimers) {
    window.clearTimeout(id);
  }
  activeTimers = [];
}

/** Play a single chord symbol (or 'Am | F' pair in sequence). */
export function playChord(chord: string, durationSec = 1.25): void {
  const parts = chord
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    playProgression(parts, Math.max(0.65, durationSec * 0.7));
    return;
  }
  const ctx = getAudioContext();
  if (!ctx || !parts.length) return;
  const notes = parseChordToMidi(parts[0]);
  triggerVoicing(ctx, notes, durationSec);
}

/** Play a sequence of chord symbols with optional callback for the active chord index. */
export function playProgression(
  chords: string[],
  stepSec = 0.95,
  onStep?: (index: number | null) => void,
): void {
  stopProgression();
  const ctx = getAudioContext();
  if (!ctx || !chords.length) return;

  chords.forEach((chord, idx) => {
    const id = window.setTimeout(() => {
      onStep?.(idx);
      const notes = parseChordToMidi(chord);
      triggerVoicing(ctx, notes, stepSec * 1.15);
    }, idx * stepSec * 1000);
    activeTimers.push(id);
  });

  const endId = window.setTimeout(() => {
    onStep?.(null);
    activeTimers = [];
  }, chords.length * stepSec * 1000 + 250);
  activeTimers.push(endId);
}

const SINGLE_CHORD_RE =
  /^[A-G][#b]?(?:maj7|maj9|min7b5|min7|min9|min6|min|m7b5|m7|m9|m6|m|dim7|dim|aug|sus2|sus4|sus|add9|7|9|6|5|°7|°|ø7|ø|\+)?(?:\/[A-G][#b]?)?$/;

/**
 * Extract the first plausible chord progression (2 to 8 chords) from a tutor's Markdown response.
 * Recognizes progressions separated by '-', '–', '—', '→', '->', or '|'.
 */
export function extractChordProgression(text: string): string[] {
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const cleaned = rawLine.replace(/[`*_~]/g, " ");
    const seqRegex =
      /\b([A-G][#b]?(?:maj7|maj9|min7b5|min7|min9|min6|min|m7b5|m7|m9|m6|m|dim7|dim|aug|sus2|sus4|sus|add9|7|9|6|5|°7|°|ø7|ø|\+)?(?:\/[A-G][#b]?)?(?:\s*(?:->|→|–|—|-|\|)\s*[A-G][#b]?(?:maj7|maj9|min7b5|min7|min9|min6|min|m7b5|m7|m9|m6|m|dim7|dim|aug|sus2|sus4|sus|add9|7|9|6|5|°7|°|ø7|ø|\+)?(?:\/[A-G][#b]?)?){1,7})\b/g;

    let match: RegExpExecArray | null;
    while ((match = seqRegex.exec(cleaned)) !== null) {
      const tokens = match[1]
        .split(/\s*(?:->|→|–|—|-|\|)\s*/)
        .map((t) => t.trim())
        .filter((t) => SINGLE_CHORD_RE.test(t));
      if (tokens.length >= 2) {
        return tokens.slice(0, 8);
      }
    }
  }
  return [];
}
