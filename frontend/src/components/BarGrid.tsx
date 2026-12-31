import { Fragment } from "react";
import type { BarAnalysis } from "../api/types";
import { BarCard } from "./BarCard";

interface BarGridProps {
  bars: BarAnalysis[];
  fallbackBpm: number;
  startBar: number | null;
  endBar: number | null;
  playingBar: number | null;
  editingBar: number | null;
  onSelectBar: (barNumber: number, shiftKey: boolean) => void;
  onStartEdit: (barNumber: number) => void;
  onCancelEdit: () => void;
  onSaveChord: (barNumber: number, userChord: string | null) => Promise<void>;
}

export function BarGrid({
  bars,
  fallbackBpm,
  startBar,
  endBar,
  playingBar,
  editingBar,
  onSelectBar,
  onStartEdit,
  onCancelEdit,
  onSaveChord,
}: BarGridProps) {
  let previousSection: string | null = null;

  return (
    <div className="bar-grid">
      {bars.map((bar) => {
        const showHeading = bar.section !== previousSection;
        previousSection = bar.section;

        const isSelected =
          startBar !== null && endBar !== null && bar.bar >= startBar && bar.bar <= endBar;

        return (
          <Fragment key={bar.bar}>
            {showHeading && <div className="section-heading">{bar.section}</div>}
            <BarCard
              bar={bar}
              fallbackBpm={fallbackBpm}
              isSelected={isSelected}
              isPlaying={playingBar === bar.bar}
              isEditing={editingBar === bar.bar}
              onSelect={onSelectBar}
              onStartEdit={onStartEdit}
              onCancelEdit={onCancelEdit}
              onSaveChord={onSaveChord}
            />
          </Fragment>
        );
      })}
    </div>
  );
}
