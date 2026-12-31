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
  autoFollow: boolean;
  onToggleAutoFollow: (next: boolean) => void;
  onSelectBar: (barNumber: number, shiftKey: boolean) => void;
}

export function BarGrid({
  bars,
  startBar,
  endBar,
  inspectedBar,
  playingBar,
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
    const card = rail.querySelector<HTMLElement>(`[data-bar="${barNumber}"]`);
    if (!card) return;

    const targetLeft = Math.max(
      0,
      card.offsetLeft - rail.clientWidth / 2 + card.offsetWidth / 2,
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
          <span>·</span>
          <span>{t.clickToInspectHint}</span>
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
          {bars.map((bar) => {
            const isSelected =
              startBar !== null &&
              endBar !== null &&
              bar.bar >= startBar &&
              bar.bar <= endBar;

            return (
              <BarCard
                key={bar.bar}
                bar={bar}
                isSelected={isSelected}
                isInspected={inspectedBar === bar.bar}
                isPlaying={playingBar === bar.bar}
                onSelect={onSelectBar}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}
