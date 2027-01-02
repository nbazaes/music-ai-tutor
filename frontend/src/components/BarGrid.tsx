import { useCallback, useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Navigation } from "lucide-react";
import type { BarAnalysis } from "../api/types";
import { useI18n } from "../i18n/I18nContext";
import { BarCard } from "./BarCard";

interface BarGridProps {
  bars: BarAnalysis[];
  startBar: number | null;
  endBar: number | null;
  inspectedBar: number | null;
  playingBar: number | null;
  playingTime: number | null;
  autoFollow: boolean;
  onToggleAutoFollow: (next: boolean) => void;
  onSelectBar: (barNumber: number, shiftKey: boolean, jumpTime?: number) => void;
}

interface ResolvedChordSlot {
  key: string;
  chord: string;
  romanNumeral: string | null;
  start: number;
  end: number;
  confidence: number;
  uncertain: boolean;
  edited: boolean;
}

function formatMeasureTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function resolveBarSlots(bar: BarAnalysis): ResolvedChordSlot[] {
  const barDur = Math.max(0.05, bar.end - bar.start);

  if (bar.user_chord && bar.user_chord.trim()) {
    const parts = bar.user_chord
      .split("|")
      .map((p) => p.trim())
      .filter(Boolean);
    const romanParts = (bar.roman_numeral ?? "")
      .split("|")
      .map((p) => p.trim());
    const step = barDur / Math.max(1, parts.length);
    return parts.map((chord, idx) => ({
      key: `${bar.bar}-user-${idx}`,
      chord,
      romanNumeral: romanParts[idx] && romanParts[idx] !== "—" ? romanParts[idx] : null,
      start: bar.start + idx * step,
      end: bar.start + (idx + 1) * step,
      confidence: 1,
      uncertain: false,
      edited: true,
    }));
  }

  if (bar.chords && bar.chords.length > 0) {
    return bar.chords.map((sc, idx) => ({
      key: `${bar.bar}-sub-${idx}`,
      chord: sc.chord,
      romanNumeral: sc.roman_numeral ?? null,
      start: sc.start,
      end: sc.end,
      confidence: sc.confidence,
      uncertain: sc.uncertain,
      edited: false,
    }));
  }

  const parts = bar.selected_chord
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  const romanParts = (bar.roman_numeral ?? "")
    .split("|")
    .map((p) => p.trim());
  const effectiveParts = parts.length > 0 ? parts : [bar.selected_chord];
  const step = barDur / effectiveParts.length;

  return effectiveParts.map((chord, idx) => ({
    key: `${bar.bar}-sel-${idx}`,
    chord,
    romanNumeral: romanParts[idx] && romanParts[idx] !== "—" ? romanParts[idx] : null,
    start: bar.start + idx * step,
    end: bar.start + (idx + 1) * step,
    confidence: bar.confidence,
    uncertain: bar.uncertain,
    edited: false,
  }));
}

export function BarGrid({
  bars,
  startBar,
  endBar,
  inspectedBar,
  playingBar,
  playingTime,
  autoFollow,
  onToggleAutoFollow,
  onSelectBar,
}: BarGridProps) {
  const { t } = useI18n();
  const railRef = useRef<HTMLDivElement | null>(null);
  const lastProgrammaticTargetRef = useRef<number | null>(null);

  const scrollToBar = useCallback((barNumber: number, smooth = true) => {
    const rail = railRef.current;
    if (!rail) return;
    const measure = rail.querySelector<HTMLElement>(`[data-bar="${barNumber}"]`);
    if (!measure) return;

    const targetLeft = Math.max(
      0,
      measure.offsetLeft - rail.clientWidth / 2 + measure.offsetWidth / 2,
    );
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rail.scrollTo({
      left: targetLeft,
      behavior: smooth && !reducedMotion ? "smooth" : "auto",
    });
  }, []);

  // Auto-scroll smoothly as playback advances through bars
  useEffect(() => {
    if (!autoFollow || playingBar === null) return;
    if (lastProgrammaticTargetRef.current === playingBar) return;
    lastProgrammaticTargetRef.current = playingBar;
    scrollToBar(playingBar, true);
  }, [autoFollow, playingBar, scrollToBar]);

  // Also center when the user picks a section or jumps to a start bar
  useEffect(() => {
    if (startBar === null) return;
    scrollToBar(startBar, true);
  }, [startBar, scrollToBar]);

  function scrollByPhrase(direction: -1 | 1) {
    const rail = railRef.current;
    if (!rail) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delta = rail.clientWidth * 0.85 * direction;
    rail.scrollBy({
      left: delta,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }

  const activeBarNum = playingBar ?? inspectedBar ?? startBar ?? bars[0]?.bar ?? 1;

  return (
    <section className="chord-stage-section" aria-label={t.chordProgression}>
      <div className="chord-stage-toolbar">
        <div className="chord-stage-meta">
          <span className="chord-stage-counter tabular">
            {t.barCounter(activeBarNum, bars.length)}
          </span>
          <span className="chord-stage-hint" aria-hidden="true">·</span>
          <span className="chord-stage-hint">{t.clickToInspectHint}</span>
        </div>

        <div className="chord-stage-actions">
          <button
            type="button"
            className={`follow-pill${autoFollow ? " active" : ""}`}
            aria-pressed={autoFollow}
            onClick={() => onToggleAutoFollow(!autoFollow)}
          >
            <Navigation size={13} aria-hidden="true" />
            <span>{autoFollow ? t.autoFollowOn : t.autoFollowOff}</span>
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            aria-label={t.prevPhrase}
            title={t.prevPhrase}
            onClick={() => scrollByPhrase(-1)}
          >
            <ChevronLeft size={16} />
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            aria-label={t.nextPhrase}
            title={t.nextPhrase}
            onClick={() => scrollByPhrase(1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <div className="chord-rail-viewport">
        <div ref={railRef} className="chord-rail">
          {bars.map((bar, barIdx) => {
            const isSelected =
              startBar !== null &&
              endBar !== null &&
              bar.bar >= startBar &&
              bar.bar <= endBar;
            const isBarPlaying = playingBar === bar.bar;
            const isBarInspected = inspectedBar === bar.bar;
            const isSectionStart =
              barIdx === 0 || bars[barIdx - 1]?.section !== bar.section;

            const slots = resolveBarSlots(bar);
            const isSplit = slots.length > 1;
            const barDur = Math.max(0.05, bar.end - bar.start);

            // Identify which individual chord card is currently playing inside this measure
            let activeSlotIndex = -1;
            if (isBarPlaying) {
              if (slots.length === 1 || playingTime === null) {
                activeSlotIndex = 0;
              } else {
                activeSlotIndex = slots.findIndex(
                  (slot) => playingTime >= slot.start - 0.02 && playingTime < slot.end,
                );
                if (activeSlotIndex === -1) {
                  activeSlotIndex = playingTime < slots[0].start ? 0 : slots.length - 1;
                }
              }
            }

            const measureClasses = ["bar-measure"];
            if (isSplit) measureClasses.push("has-split");
            if (isSelected) measureClasses.push("selected");
            if (isBarPlaying) measureClasses.push("playing");
            if (isSectionStart) measureClasses.push("section-start");

            return (
              <div
                key={bar.bar}
                data-bar={bar.bar}
                className={measureClasses.join(" ")}
                aria-label={t.measureLabel(bar.bar)}
              >
                <div className="bar-measure-ruler">
                  <div className="bar-measure-ruler-left">
                    <span className="bar-measure-num tabular">#{bar.bar}</span>
                    {isSectionStart && bar.section && bar.section !== "unknown" && (
                      <span className="bar-measure-section">{bar.section}</span>
                    )}
                  </div>
                  <span className="bar-measure-time tabular">
                    {formatMeasureTime(bar.start)}
                  </span>
                </div>

                <div className="bar-measure-cards">
                  {slots.map((slot, slotIdx) => {
                    const slotDur = Math.max(0.05, slot.end - slot.start);
                    return (
                      <BarCard
                        key={slot.key}
                        barNumber={bar.bar}
                        chord={slot.chord}
                        romanNumeral={slot.romanNumeral}
                        confidence={slot.confidence}
                        uncertain={slot.uncertain}
                        edited={slot.edited}
                        isSelected={isSelected}
                        isInspected={isBarInspected}
                        isPlaying={isBarPlaying && activeSlotIndex === slotIdx}
                        isSplit={isSplit}
                        flexWeight={slotDur / barDur}
                        onSelect={(shiftKey) =>
                          onSelectBar(bar.bar, shiftKey, slot.start)
                        }
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
