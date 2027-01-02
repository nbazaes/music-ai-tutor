import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { getSongExportUrl } from "../api/client";
import type { ExportFormat, SongAnalysis } from "../api/types";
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
  const [exportOpen, setExportOpen] = useState(false);
  const exportWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (
        exportWrapRef.current &&
        !exportWrapRef.current.contains(event.target as Node)
      ) {
        setExportOpen(false);
      }
    }
    window.addEventListener("mousedown", handleOutsideClick);
    return () => window.removeEventListener("mousedown", handleOutsideClick);
  }, [exportOpen]);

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

  const exportItems: { format: ExportFormat; label: string }[] = [
    { format: "midi", label: t.exportMidi },
    { format: "chordpro", label: t.exportChordPro },
    { format: "txt", label: t.exportLeadSheet },
    { format: "json", label: t.exportJson },
  ];

  return (
    <section className="surface-card song-header-card">
      <div className="song-header-top">
        <div className="song-title-group">
          <div className="song-title-row">
            <h2 className="song-filename" title={analysis.filename}>
              {analysis.filename}
            </h2>

            <div ref={exportWrapRef} className="export-dropdown-wrap">
              <button
                type="button"
                className={`btn-secondary-sm export-trigger${exportOpen ? " active" : ""}`}
                aria-expanded={exportOpen}
                aria-haspopup="menu"
                aria-label={t.exportBtn}
                title={t.exportBtn}
                onClick={() => setExportOpen((prev) => !prev)}
              >
                <Download size={14} aria-hidden="true" />
                <span className="export-btn-label">{t.exportBtn}</span>
              </button>

              {exportOpen && (
                <div className="export-menu" role="menu">
                  {exportItems.map((item) => (
                    <a
                      key={item.format}
                      role="menuitem"
                      className="export-menu-item"
                      href={getSongExportUrl(analysis.song_id, item.format)}
                      download
                      onClick={() => setExportOpen(false)}
                    >
                      {item.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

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
