import { useMemo } from "react";
import type { BarAnalysis } from "../api/types";

export interface SectionGroup {
  label: string;
  startBar: number;
  endBar: number;
}

interface SectionPillsProps {
  bars: BarAnalysis[];
  startBar: number | null;
  endBar: number | null;
  playingBar: number | null;
  onSelectRange: (startBar: number, endBar: number) => void;
}

export function SectionPills({
  bars,
  startBar,
  endBar,
  playingBar,
  onSelectRange,
}: SectionPillsProps) {
  const groups = useMemo<SectionGroup[]>(() => {
    const result: SectionGroup[] = [];
    for (const bar of bars) {
      const last = result[result.length - 1];
      if (last && last.label === bar.section) {
        last.endBar = bar.bar;
      } else {
        result.push({ label: bar.section, startBar: bar.bar, endBar: bar.bar });
      }
    }
    return result;
  }, [bars]);

  if (!groups.length) return null;

  return (
    <div className="section-pills">
      {groups.map((g, idx) => {
        const isSelectedRange = startBar === g.startBar && endBar === g.endBar;
        const isPlayingInSection =
          playingBar !== null && playingBar >= g.startBar && playingBar <= g.endBar;
        const active = isSelectedRange || (startBar === null && isPlayingInSection);

        return (
          <button
            key={`${g.label}-${g.startBar}-${idx}`}
            type="button"
            className={`section-pill${active ? " active" : ""}`}
            onClick={() => onSelectRange(g.startBar, g.endBar)}
            title={`${g.label} (${g.startBar}–${g.endBar})`}
          >
            {g.label}
          </button>
        );
      })}
    </div>
  );
}
