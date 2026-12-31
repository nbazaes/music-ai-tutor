import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import {
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { BarAnalysis } from "../api/types";
import { useI18n } from "../i18n/I18nContext";

export interface SelectionBounds {
  start: number;
  end: number;
}

interface AudioPlayerBarProps {
  audioRef: RefObject<HTMLAudioElement | null>;
  audioUrl: string;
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

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function AudioPlayerBar({
  audioRef,
  audioUrl,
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

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationHint || 0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [muted, setMuted] = useState(false);

  const hasSelection = selectionBounds !== null && startBar !== null && endBar !== null;
  const effectiveDuration = duration > 0 ? duration : durationHint || 1;

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(durationHint || 0);
  }, [audioUrl, durationHint]);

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
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  }

  function handleToggleMute() {
    const next = !muted;
    setMuted(next);
    if (audioRef.current) {
      audioRef.current.muted = next;
    }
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
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          e.currentTarget.playbackRate = playbackRate;
          e.currentTarget.muted = muted;
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
          onTimeUpdate();
        }}
      />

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
    </section>
  );
}
