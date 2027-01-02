import { useI18n } from "../i18n/I18nContext";

export interface ChordSlotProps {
  barNumber: number;
  chord: string;
  romanNumeral: string | null;
  confidence: number;
  uncertain: boolean;
  edited: boolean;
  isSelected: boolean;
  isInspected: boolean;
  isPlaying: boolean;
  isSplit: boolean;
  flexWeight: number;
  onSelect: (shiftKey: boolean) => void;
}

export function BarCard({
  barNumber,
  chord,
  romanNumeral,
  confidence,
  uncertain,
  edited,
  isSelected,
  isInspected,
  isPlaying,
  isSplit,
  flexWeight,
  onSelect,
}: ChordSlotProps) {
  const { t } = useI18n();
  const confPct = Math.round(confidence * 100);
  const isLowConf = !edited && confidence < 0.58;

  const classes = ["bar-card"];
  if (isSplit) classes.push("split");
  if (isSelected) classes.push("selected");
  if (isInspected) classes.push("inspected");
  if (isPlaying) classes.push("playing");
  if (edited) {
    classes.push("edited");
  } else if (uncertain) {
    classes.push("uncertain");
  }

  return (
    <button
      type="button"
      className={classes.join(" ")}
      style={{ flex: `${Math.max(0.25, flexWeight)} 1 0%` }}
      aria-pressed={isSelected || isInspected}
      aria-label={`#${barNumber} ${chord}${romanNumeral ? ` (${romanNumeral})` : ""}, ${t.confidenceLabel(confPct)}`}
      onClick={(e) => onSelect(e.shiftKey)}
    >
      <div className="bar-card-head">
        {romanNumeral ? (
          <span className="bar-roman tabular" title={`${t.romanLabel}: ${romanNumeral}`}>
            {romanNumeral}
          </span>
        ) : (
          <span className="bar-roman empty tabular">—</span>
        )}

        {edited ? (
          <span className="bar-flag edited">{t.editedBadge}</span>
        ) : uncertain ? (
          <span
            className="bar-flag uncertain uncertain-mark"
            title={t.uncertainTooltip}
            aria-label={t.uncertainBadge}
          >
            ?
          </span>
        ) : null}
      </div>

      <div className="bar-chord-main" title={chord}>
        {chord}
      </div>

      <div className="bar-confidence">
        <div className="conf-track" aria-hidden="true">
          <div
            className={`conf-fill${edited ? " edited" : isLowConf ? " low" : ""}`}
            style={{ transform: `scaleX(${edited ? 1 : confPct / 100})` }}
          />
        </div>
        <span className={`conf-pct tabular${isLowConf ? " low" : ""}`}>
          {edited ? "100%" : `${confPct}%`}
        </span>
      </div>
    </button>
  );
}
