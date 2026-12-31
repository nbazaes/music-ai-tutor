import type { BarAnalysis } from "../api/types";
import { useI18n } from "../i18n/I18nContext";

interface BarCardProps {
  bar: BarAnalysis;
  isSelected: boolean;
  isInspected: boolean;
  isPlaying: boolean;
  onSelect: (barNumber: number, shiftKey: boolean) => void;
}

export function BarCard({
  bar,
  isSelected,
  isInspected,
  isPlaying,
  onSelect,
}: BarCardProps) {
  const { t } = useI18n();
  const displayChord = bar.user_chord ?? bar.selected_chord;
  const confPct = Math.round(bar.confidence * 100);
  const isLowConf = !bar.user_chord && bar.confidence < 0.58;

  const classes = ["bar-card"];
  if (isSelected) classes.push("selected");
  if (isInspected) classes.push("inspected");
  if (isPlaying) classes.push("playing");
  if (bar.user_chord) {
    classes.push("edited");
  } else if (bar.uncertain) {
    classes.push("uncertain");
  }

  return (
    <button
      type="button"
      data-bar={bar.bar}
      className={classes.join(" ")}
      aria-pressed={isSelected || isInspected}
      aria-label={`#${bar.bar} ${displayChord}, ${t.confidenceLabel(confPct)}`}
      onClick={(e) => onSelect(bar.bar, e.shiftKey)}
    >
      <div className="bar-card-head">
        <span className="bar-number tabular">#{bar.bar}</span>
        {bar.user_chord ? (
          <span className="bar-flag edited">{t.editedBadge}</span>
        ) : bar.uncertain ? (
          <span className="bar-flag uncertain">{t.uncertainBadge}</span>
        ) : null}
      </div>

      <div className="bar-chord-main" title={displayChord}>
        {displayChord}
      </div>

      <div className="bar-confidence">
        <div className="conf-track" aria-hidden="true">
          <div
            className={`conf-fill${bar.user_chord ? " edited" : isLowConf ? " low" : ""}`}
            style={{ transform: `scaleX(${bar.user_chord ? 1 : confPct / 100})` }}
          />
        </div>
        <span className={`conf-pct tabular${isLowConf ? " low" : ""}`}>
          {bar.user_chord ? "100%" : `${confPct}%`}
        </span>
      </div>
    </button>
  );
}
