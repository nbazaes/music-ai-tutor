export const DRIFT_ENGAGE_SEC = 0.035;
export const DRIFT_RELEASE_SEC = 0.012;
export const HARD_SEEK_THRESHOLD_SEC = 0.6;
export const HARD_SEEK_COOLDOWN_MS = 1500;
export const MAX_RATE_NUDGE = 0.05;
export const PLL_GAIN = 0.35;

export interface StemSyncState {
  lastSeekAt: number;
  adjusting: boolean;
}

export type StemSyncAction =
  | { kind: "noop"; nextState: StemSyncState }
  | { kind: "seek"; targetTime: number; playbackRate: number; nextState: StemSyncState }
  | { kind: "rate"; playbackRate: number; nextState: StemSyncState };

export const INITIAL_STEM_SYNC_STATE: StemSyncState = {
  lastSeekAt: 0,
  adjusting: false,
};

/**
 * Decide how to keep a stem <audio> element synchronized with the master clock
 * without causing seek-induced audio dropouts.
 *
 * - Small drifts (35ms..600ms) are corrected smoothly via a bounded playbackRate
 *   nudge (PLL) with a hysteresis deadband (releases below 12ms).
 * - Hard seeks only occur on explicit seeks (forceSeek) or large desyncs (>600ms)
 *   subject to a per-stem cooldown, and never while the element is already seeking
 *   or still buffering.
 */
export function computeStemSyncAction(params: {
  masterTime: number;
  stemTime: number;
  baseRate: number;
  nowMs: number;
  forceSeek: boolean;
  isSeeking: boolean;
  readyState: number;
  state: StemSyncState;
}): StemSyncAction {
  const {
    masterTime,
    stemTime,
    baseRate,
    nowMs,
    forceSeek,
    isSeeking,
    readyState,
    state,
  } = params;

  if (readyState < 1) {
    return { kind: "noop", nextState: state };
  }

  const drift = masterTime - stemTime;
  const absDrift = Math.abs(drift);

  if (forceSeek) {
    return {
      kind: "seek",
      targetTime: masterTime,
      playbackRate: baseRate,
      nextState: { lastSeekAt: nowMs, adjusting: false },
    };
  }

  if (isSeeking || readyState < 3) {
    return { kind: "noop", nextState: state };
  }

  if (absDrift > HARD_SEEK_THRESHOLD_SEC) {
    if (nowMs - state.lastSeekAt >= HARD_SEEK_COOLDOWN_MS) {
      return {
        kind: "seek",
        targetTime: masterTime,
        playbackRate: baseRate,
        nextState: { lastSeekAt: nowMs, adjusting: false },
      };
    }
    return { kind: "noop", nextState: state };
  }

  const shouldAdjust = state.adjusting
    ? absDrift > DRIFT_RELEASE_SEC
    : absDrift > DRIFT_ENGAGE_SEC;

  if (shouldAdjust) {
    const nudge = Math.max(-MAX_RATE_NUDGE, Math.min(MAX_RATE_NUDGE, drift * PLL_GAIN));
    return {
      kind: "rate",
      playbackRate: baseRate * (1 + nudge),
      nextState: { ...state, adjusting: true },
    };
  }

  if (state.adjusting) {
    return {
      kind: "rate",
      playbackRate: baseRate,
      nextState: { ...state, adjusting: false },
    };
  }

  return { kind: "noop", nextState: state };
}
