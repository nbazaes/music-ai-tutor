import type { SongAnalysis } from "../api/types";
import { ALL_KEYS } from "../constants/music";
import { useI18n } from "../i18n/I18nContext";
import { SectionPills } from "./SectionPills";

interface SongMetaBarProps {
  analysis: SongAnalysis;
  startBar: number | null;
  endBar: number | null;
  playingBar: number | null;
  onChangeKey: (newKey: string) => void;
  onSelectRange: (startBar: number, endBar: number) => void;
}

export function SongMetaBar({
  analysis,
  startBar,
  endBar,
  playingBar,
  onChangeKey,
  onSelectRange,
}: SongMetaBarProps) {
  const { t } = useI18n();

  const bpmRange = analysis.metadata?.bpm_range;
  const hasVariableBpm =
    Array.isArray(bpmRange) &&
    bpmRange.length === 2 &&
    typeof bpmRange[0] === "number" &&
    typeof bpmRange[1] === "number" &&
    bpmRange[1] - bpmRange[0] > 15;

  const bpmText = hasVariableBpm
    ? t.bpmVariable(Math.round(analysis.bpm), Math.round(bpmRange[0]), Math.round(bpmRange[1]))
    : t.bpmFixed(Math.round(analysis.bpm));

  const uncertainCount = analysis.bars.filter((b) => b.uncertain && !b.user_chord).length;

  const currentKey = analysis.key.key;
  const keyOptions = (ALL_KEYS as readonly string[]).includes(currentKey)
    ? ALL_KEYS
    : [currentKey, ...ALL_KEYS];

  const showRelativeButton =
    analysis.key.ambiguous_relative &&
    !analysis.key.user_override &&
    Boolean(analysis.key.relative_key);

  return (
    <section className="surface-card song-header-card">
      <div className="song-header-top">
        <div className="song-title-group">
          <h2 className="song-filename" title={analysis.filename}>
            {analysis.filename}
          </h2>
          <div className="meta-chips">
            <span className="meta-chip tabular">{bpmText}</span>
            <span className="meta-chip tabular">{t.barsCount(analysis.bars.length)}</span>
            {uncertainCount > 0 && (
              <span className="meta-chip warn tabular">{t.uncertainCount(uncertainCount)}</span>
            )}
            <div className="key-control">
              <select
                id="keySelect"
                className="key-select"
                aria-label={t.keyLabel}
                value={currentKey}
                onChange={(e) => onChangeKey(e.target.value)}
              >
                {keyOptions.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>

              {showRelativeButton && (
                <button
                  type="button"
                  className="relative-key-btn"
                  onClick={() => onChangeKey(analysis.key.relative_key)}
                >
                  {t.tryRelative(analysis.key.relative_key)}
                </button>
              )}
            </div>
          </div>
        </div>

        <SectionPills
          bars={analysis.bars}
          startBar={startBar}
          endBar={endBar}
          playingBar={playingBar}
          onSelectRange={onSelectRange}
        />
      </div>
    </section>
  );
}
