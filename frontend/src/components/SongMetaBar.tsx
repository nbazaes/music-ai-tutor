import type { SongAnalysis } from "../api/types";
import { ALL_KEYS } from "../constants/music";

interface SongMetaBarProps {
  analysis: SongAnalysis;
  onChangeKey: (newKey: string) => void;
}

export function SongMetaBar({ analysis, onChangeKey }: SongMetaBarProps) {
  const bpmRange = analysis.metadata?.bpm_range;
  const hasVariableBpm =
    Array.isArray(bpmRange) &&
    bpmRange.length === 2 &&
    typeof bpmRange[0] === "number" &&
    typeof bpmRange[1] === "number" &&
    bpmRange[1] - bpmRange[0] > 15;

  const bpmText = hasVariableBpm
    ? `${analysis.bpm} BPM (rango ${Math.round(bpmRange[0])}–${Math.round(bpmRange[1])})`
    : `${analysis.bpm} BPM`;

  const uncertainCount = analysis.bars.filter((b) => b.uncertain && !b.user_chord).length;

  const currentKey = analysis.key.key;
  const keyOptions = (ALL_KEYS as readonly string[]).includes(currentKey)
    ? ALL_KEYS
    : [currentKey, ...ALL_KEYS];

  const showRelativeButton =
    analysis.key.ambiguous_relative && !analysis.key.user_override && Boolean(analysis.key.relative_key);

  return (
    <div className="meta-bar">
      <div>
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>{analysis.filename}</h2>
        <div className="meta-chips">
          <span className="chip">{bpmText}</span>
          <span className="chip">{analysis.bars.length} compases</span>
          {uncertainCount > 0 && <span className="chip chip-warn">{uncertainCount} dudosos</span>}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <label htmlFor="keySelect">Tonalidad:</label>
        <select
          id="keySelect"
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
            onClick={() => onChangeKey(analysis.key.relative_key)}
          >
            Probar relativa: {analysis.key.relative_key}
          </button>
        )}
      </div>
    </div>
  );
}
