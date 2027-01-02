import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import {
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { getSongStemUrl } from "../api/client";
import type { BarAnalysis, StemName } from "../api/types";
import { useI18n } from "../i18n/I18nContext";
import {
  computeStemSyncAction,
  INITIAL_STEM_SYNC_STATE,
  type StemSyncState,
} from "../utils/stemSync";

export interface SelectionBounds {
  start: number;
  end: number;
}

interface AudioPlayerBarProps {
  audioRef: RefObject<HTMLAudioElement | null>;
  songId: string;
  audioUrl: string;
  availableStems: StemName[];
  durationHint: number;
  bars: BarAnalysis[];
  startBar: number | null;
  endBar: number | null;
  playingBar: number | null;
  selectionBounds: SelectionBounds | null;
  loopActive: boolean;
  onTimeUpdate: () => void;
  onToggleLoop: () => void;
  onClearSelection: () => void;
  onJumpToBar: (barNumber: number) => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25] as const;

const DEFAULT_STEM_VOLUMES: Record<StemName, number> = {
  vocals: 1,
  bass: 1,
  drums: 1,
  other: 1,
};

const DEFAULT_STEM_MUTED: Record<StemName, boolean> = {
  vocals: false,
  bass: false,
  drums: false,
  other: false,
};

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function AudioPlayerBar({
  audioRef,
  songId,
  audioUrl,
  availableStems,
  durationHint,
  bars,
  startBar,
  endBar,
  playingBar,
  selectionBounds,
  loopActive,
  onTimeUpdate,
  onToggleLoop,
  onClearSelection,
  onJumpToBar,
}: AudioPlayerBarProps) {
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const stemRefs = useRef<Partial<Record<StemName, HTMLAudioElement | null>>>({});
  const stemSyncRef = useRef<Partial<Record<StemName, StemSyncState>>>({});

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationHint || 0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [muted, setMuted] = useState(false);

  const [mixerOpen, setMixerOpen] = useState(false);
  const [stemVolumes, setStemVolumes] = useState<Record<StemName, number>>(DEFAULT_STEM_VOLUMES);
  const [stemMuted, setStemMuted] = useState<Record<StemName, boolean>>(DEFAULT_STEM_MUTED);
  const [soloStem, setSoloStem] = useState<StemName | null>(null);

  const hasSelection = selectionBounds !== null && startBar !== null && endBar !== null;
  const effectiveDuration = duration > 0 ? duration : durationHint || 1;
  const hasStems = availableStems.length > 0;

  // Stems mode engages automatically as soon as the user mutes, solos, or tweaks any stem volume
  const stemsActive = useMemo(() => {
    if (!hasStems) return false;
    if (soloStem !== null) return true;
    return availableStems.some(
      (stem) => stemMuted[stem] || stemVolumes[stem] < 0.99,
    );
  }, [availableStems, hasStems, soloStem, stemMuted, stemVolumes]);

  // Reset player & stem mixer when song changes
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(durationHint || 0);
    setStemVolumes(DEFAULT_STEM_VOLUMES);
    setStemMuted(DEFAULT_STEM_MUTED);
    setSoloStem(null);
    setMixerOpen(false);
    stemSyncRef.current = {};
  }, [audioUrl, durationHint]);

  const isStemSilenced = useCallback(
    (stem: StemName): boolean =>
      muted ||
      (soloStem !== null ? soloStem !== stem : stemMuted[stem]) ||
      stemVolumes[stem] <= 0.001,
    [muted, soloStem, stemMuted, stemVolumes],
  );

  // Apply base playbackRate whenever user changes speed
  useEffect(() => {
    const master = audioRef.current;
    if (master) {
      master.playbackRate = playbackRate;
    }
    for (const stem of availableStems) {
      const el = stemRefs.current[stem];
      if (el) {
        el.playbackRate = playbackRate;
      }
      const prev = stemSyncRef.current[stem];
      if (prev) {
        stemSyncRef.current[stem] = { ...prev, adjusting: false };
      }
    }
  }, [audioRef, availableStems, playbackRate]);

  // Keep master <audio> muted when stems mixer is active, update levels, and
  // start/pause only stems whose audible state changed (never hard-seeking already-playing stems).
  const syncStemLevelsAndMaster = useCallback(() => {
    const master = audioRef.current;
    if (master) {
      master.muted = stemsActive ? true : muted;
      master.playbackRate = playbackRate;
    }

    const nowMs = performance.now();
    for (const stem of availableStems) {
      const el = stemRefs.current[stem];
      if (!el) continue;

      if (!stemsActive || isStemSilenced(stem)) {
        el.muted = true;
        el.volume = 0;
        if (!el.paused) el.pause();
        const prev = stemSyncRef.current[stem];
        if (prev?.adjusting) {
          el.playbackRate = playbackRate;
          stemSyncRef.current[stem] = { ...prev, adjusting: false };
        }
        continue;
      }

      el.muted = false;
      el.volume = Math.min(1, Math.max(0, stemVolumes[stem]));

      if (!master) continue;
      if (!master.paused && el.paused) {
        el.playbackRate = playbackRate;
        if (el.readyState >= 1) {
          el.currentTime = master.currentTime;
          stemSyncRef.current[stem] = { lastSeekAt: nowMs, adjusting: false };
        }
        void el.play().catch(() => {});
      } else if (master.paused && !el.paused) {
        el.pause();
      }
    }
  }, [audioRef, availableStems, isStemSilenced, muted, playbackRate, stemVolumes, stemsActive]);

  useEffect(() => {
    syncStemLevelsAndMaster();
  }, [syncStemLevelsAndMaster]);

  const syncStemsToMasterTime = useCallback(
    (forceSeek = false) => {
      if (!stemsActive) return;
      const master = audioRef.current;
      if (!master) return;
      const target = master.currentTime;
      const nowMs = performance.now();

      for (const stem of availableStems) {
        if (isStemSilenced(stem)) continue;
        const el = stemRefs.current[stem];
        if (!el) continue;
        if (!forceSeek && (el.paused || master.paused)) continue;

        const prevState = stemSyncRef.current[stem] ?? INITIAL_STEM_SYNC_STATE;
        const action = computeStemSyncAction({
          masterTime: target,
          stemTime: el.currentTime,
          baseRate: playbackRate,
          nowMs,
          forceSeek,
          isSeeking: el.seeking,
          readyState: el.readyState,
          state: prevState,
        });

        stemSyncRef.current[stem] = action.nextState;
        if (action.kind === "seek") {
          el.playbackRate = action.playbackRate;
          el.currentTime = action.targetTime;
        } else if (action.kind === "rate") {
          el.playbackRate = action.playbackRate;
        }
      }
    },
    [audioRef, availableStems, isStemSilenced, playbackRate, stemsActive],
  );

  // Keyboard Space to play/pause when not focused in an input
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      const audio = audioRef.current;
      if (!audio) return;
      if (audio.paused) {
        void audio.play().catch(() => {});
      } else {
        audio.pause();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [audioRef]);

  const sectionBands = useMemo(() => {
    if (!bars.length || effectiveDuration <= 0) return [];
    const bands: { label: string; start: number; end: number }[] = [];
    for (const b of bars) {
      const last = bands[bands.length - 1];
      if (last && last.label === b.section) {
        last.end = b.end;
      } else {
        bands.push({ label: b.section, start: b.start, end: b.end });
      }
    }
    return bands.map((band) => ({
      ...band,
      widthPct: Math.max(1, ((band.end - band.start) / effectiveDuration) * 100),
    }));
  }, [bars, effectiveDuration]);

  function handlePlayPause() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }

  function handleSeek(event: MouseEvent<HTMLDivElement>) {
    const track = trackRef.current;
    const audio = audioRef.current;
    if (!track || !audio || effectiveDuration <= 0) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const nextTime = ratio * effectiveDuration;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
    syncStemsToMasterTime(true);
    onTimeUpdate();
  }

  function handleStepBar(delta: -1 | 1) {
    if (!bars.length) return;
    const currentIdx = bars.findIndex((b) => b.bar === (playingBar ?? startBar ?? bars[0].bar));
    const baseIdx = currentIdx >= 0 ? currentIdx : 0;
    const nextIdx = Math.min(bars.length - 1, Math.max(0, baseIdx + delta));
    onJumpToBar(bars[nextIdx].bar);
  }

  function handleRateChange(nextRate: number) {
    setPlaybackRate(nextRate);
  }

  function handleToggleMute() {
    setMuted((prev) => !prev);
  }

  function handleResetMixer() {
    setStemVolumes(DEFAULT_STEM_VOLUMES);
    setStemMuted(DEFAULT_STEM_MUTED);
    setSoloStem(null);
  }

  function stemLabel(stem: StemName): string {
    if (stem === "vocals") return t.stemVocals;
    if (stem === "bass") return t.stemBass;
    if (stem === "drums") return t.stemDrums;
    return t.stemOther;
  }

  const progressPct = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));
  const loopLeftPct = selectionBounds
    ? Math.min(100, Math.max(0, (selectionBounds.start / effectiveDuration) * 100))
    : 0;
  const loopWidthPct = selectionBounds
    ? Math.min(100 - loopLeftPct, Math.max(1, ((selectionBounds.end - selectionBounds.start) / effectiveDuration) * 100))
    : 0;

  return (
    <section className="surface-card transport-dock">
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onPlay={() => {
          setIsPlaying(true);
          if (stemsActive) {
            const target = audioRef.current?.currentTime ?? 0;
            const nowMs = performance.now();
            for (const stem of availableStems) {
              if (isStemSilenced(stem)) continue;
              const el = stemRefs.current[stem];
              if (!el) continue;
              el.playbackRate = playbackRate;
              if (el.readyState >= 1 && Math.abs(el.currentTime - target) > 0.04) {
                el.currentTime = target;
                stemSyncRef.current[stem] = { lastSeekAt: nowMs, adjusting: false };
              }
              void el.play().catch(() => {});
            }
          }
        }}
        onPause={() => {
          setIsPlaying(false);
          for (const stem of availableStems) {
            const el = stemRefs.current[stem];
            if (el && !el.paused) el.pause();
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          for (const stem of availableStems) {
            const el = stemRefs.current[stem];
            if (el && !el.paused) el.pause();
          }
        }}
        onSeeked={() => syncStemsToMasterTime(true)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          e.currentTarget.playbackRate = playbackRate;
          e.currentTarget.muted = stemsActive ? true : muted;
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
          syncStemsToMasterTime(false);
          onTimeUpdate();
        }}
      />

      {/* Hidden synchronized stem audio elements (mounted only when mixer is open or active) */}
      {(mixerOpen || stemsActive) &&
        availableStems.map((stem) => (
          <audio
            key={`${songId}-${stem}`}
            ref={(el) => {
              stemRefs.current[stem] = el;
            }}
            src={getSongStemUrl(songId, stem)}
            preload="auto"
            onLoadedMetadata={(e) => {
              e.currentTarget.playbackRate = playbackRate;
              const master = audioRef.current;
              const silenced = !stemsActive || isStemSilenced(stem);
              e.currentTarget.muted = silenced;
              e.currentTarget.volume = silenced
                ? 0
                : Math.min(1, Math.max(0, stemVolumes[stem]));
              if (master && !silenced) {
                e.currentTarget.currentTime = master.currentTime;
                stemSyncRef.current[stem] = {
                  lastSeekAt: performance.now(),
                  adjusting: false,
                };
                if (!master.paused) {
                  void e.currentTarget.play().catch(() => {});
                }
              }
            }}
          />
        ))}

      <div className="transport-main-row">
        <div className="transport-controls">
          <button
            type="button"
            className="transport-icon-btn"
            aria-label={t.prevBar}
            title={t.prevBar}
            onClick={() => handleStepBar(-1)}
          >
            <SkipBack size={16} />
          </button>

          <button
            type="button"
            className="play-btn"
            aria-label={isPlaying ? t.pause : t.play}
            title={isPlaying ? t.pause : t.play}
            onClick={handlePlayPause}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: 2 }} />}
          </button>

          <button
            type="button"
            className="transport-icon-btn"
            aria-label={t.nextBar}
            title={t.nextBar}
            onClick={() => handleStepBar(1)}
          >
            <SkipForward size={16} />
          </button>
        </div>

        <div className="timeline-wrap">
          <div
            ref={trackRef}
            className="timeline-track"
            role="slider"
            tabIndex={0}
            aria-label={t.play}
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleSeek}
          >
            <div className="timeline-sections" aria-hidden="true">
              {sectionBands.map((band, idx) => (
                <div
                  key={`${band.label}-${idx}`}
                  className="timeline-section-band"
                  style={{ width: `${band.widthPct}%` }}
                />
              ))}
            </div>

            {selectionBounds && (
              <div
                className="timeline-loop-region"
                style={{ left: `${loopLeftPct}%`, width: `${loopWidthPct}%` }}
                aria-hidden="true"
              />
            )}

            <div
              className="timeline-progress-fill"
              style={{ width: `${progressPct}%` }}
              aria-hidden="true"
            />
            <div
              className="timeline-playhead"
              style={{ left: `${progressPct}%` }}
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="timeline-time tabular">
          {formatClock(currentTime)} / {formatClock(effectiveDuration)}
        </div>
      </div>

      <div className="transport-secondary-row">
        <span className="transport-selection-label">
          {hasSelection
            ? `${t.selectionSummary(startBar, endBar)} (${formatClock(selectionBounds.start)}–${formatClock(selectionBounds.end)})`
            : t.noSelectionHint}
        </span>

        <div className="transport-right-tools">
          {hasStems && (
            <button
              type="button"
              className={`loop-toggle-btn stems-toggle-btn${mixerOpen || stemsActive ? " active" : ""}`}
              aria-expanded={mixerOpen}
              onClick={() => setMixerOpen((prev) => !prev)}
            >
              <Sliders size={14} aria-hidden="true" />
              <span>{stemsActive ? t.stemsActiveBadge : t.stemsToggle}</span>
            </button>
          )}

          <button
            type="button"
            className={`loop-toggle-btn${loopActive ? " active" : ""}`}
            disabled={!hasSelection}
            aria-pressed={loopActive}
            onClick={onToggleLoop}
          >
            <Repeat size={14} aria-hidden="true" />
            <span>{hasSelection ? t.loopRange(startBar, endBar) : t.loopEmpty}</span>
          </button>

          {hasSelection && (
            <button
              type="button"
              className="transport-icon-btn"
              aria-label={t.clearSelection}
              title={t.clearSelection}
              onClick={onClearSelection}
            >
              <X size={15} />
            </button>
          )}

          <select
            className="speed-select tabular"
            aria-label={t.speedLabel}
            value={playbackRate}
            onChange={(e) => handleRateChange(Number(e.target.value))}
          >
            {SPEED_OPTIONS.map((rate) => (
              <option key={rate} value={rate}>
                {rate.toFixed(rate % 1 === 0 ? 1 : 2)}x
              </option>
            ))}
          </select>

          <button
            type="button"
            className="transport-icon-btn"
            aria-label={muted ? t.unmute : t.mute}
            title={muted ? t.unmute : t.mute}
            onClick={handleToggleMute}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </div>

      {hasStems && mixerOpen && (
        <div className="stems-mixer-panel">
          <div className="stems-mixer-header">
            <span className="stems-mixer-title">{t.stemsToggle}</span>
            {stemsActive && (
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={handleResetMixer}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>{t.stemsReset}</span>
              </button>
            )}
          </div>

          <div className="stems-grid">
            {availableStems.map((stem) => {
              const isSolo = soloStem === stem;
              const isMuted = stemMuted[stem] || (soloStem !== null && soloStem !== stem);
              const volPct = Math.round(stemVolumes[stem] * 100);
              return (
                <div
                  key={stem}
                  className={`stem-channel${isMuted ? " muted" : ""}${isSolo ? " solo" : ""}`}
                >
                  <div className="stem-channel-top">
                    <span className="stem-name">{stemLabel(stem)}</span>
                    <div className="stem-btns">
                      <button
                        type="button"
                        className={`stem-pill-btn mute${stemMuted[stem] ? " active" : ""}`}
                        title={t.stemMuteTitle}
                        aria-pressed={stemMuted[stem]}
                        onClick={() =>
                          setStemMuted((prev) => ({ ...prev, [stem]: !prev[stem] }))
                        }
                      >
                        {t.stemMuteShort}
                      </button>
                      <button
                        type="button"
                        className={`stem-pill-btn solo${isSolo ? " active" : ""}`}
                        title={t.stemSoloTitle}
                        aria-pressed={isSolo}
                        onClick={() =>
                          setSoloStem((prev) => (prev === stem ? null : stem))
                        }
                      >
                        {t.stemSoloShort}
                      </button>
                    </div>
                  </div>

                  <div className="stem-slider-row">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      className="stem-slider"
                      aria-label={stemLabel(stem)}
                      value={volPct}
                      onChange={(e) => {
                        const nextVal = Number(e.target.value) / 100;
                        setStemVolumes((prev) => ({ ...prev, [stem]: nextVal }));
                        if (nextVal > 0 && stemMuted[stem]) {
                          setStemMuted((prev) => ({ ...prev, [stem]: false }));
                        }
                      }}
                    />
                    <span className="stem-vol-pct tabular">{volPct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
