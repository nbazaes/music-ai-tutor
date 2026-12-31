import { useMemo } from "react";
import type { BarAnalysis } from "../api/types";

interface SectionGroup {
  label: string;
  startBar: number;
  endBar: number;
}

interface SectionPillsProps {
  bars: BarAnalysis[];
  onSelectRange: (startBar: number, endBar: number) => void;
}

export function SectionPills({ bars, onSelectRange }: SectionPillsProps) {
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
      {groups.map((g, idx) => (
        <button
          key={`${g.label}-${g.startBar}-${idx}`}
          type="button"
          onClick={() => onSelectRange(g.startBar, g.endBar)}
        >
          {g.label} ({g.startBar}–{g.endBar})
        </button>
      ))}
    </div>
  );
}
