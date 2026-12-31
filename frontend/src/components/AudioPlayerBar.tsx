import type { RefObject } from "react";

export interface SelectionBounds {
  start: number;
  end: number;
}

interface AudioPlayerBarProps {
  audioRef: RefObject<HTMLAudioElement | null>;
  audioUrl: string;
  startBar: number | null;
  endBar: number | null;
  selectionBounds: SelectionBounds | null;
  loopActive: boolean;
  onTimeUpdate: () => void;
  onToggleLoop: () => void;
  onClearSelection: () => void;
}

export function AudioPlayerBar({
  audioRef,
  audioUrl,
  startBar,
  endBar,
  selectionBounds,
  loopActive,
  onTimeUpdate,
  onToggleLoop,
  onClearSelection,
}: AudioPlayerBarProps) {
  const hasSelection = selectionBounds !== null && startBar !== null && endBar !== null;

  return (
    <div className="player-bar">
      <audio
        ref={audioRef}
        src={audioUrl}
        controls
        preload="metadata"
        onTimeUpdate={onTimeUpdate}
      />

      <div className="loop-controls">
        <span>
          {hasSelection
            ? `Fragmento: compases ${startBar}–${endBar} (${selectionBounds.start.toFixed(1)}s – ${selectionBounds.end.toFixed(1)}s)`
            : "Clic en un compás (y Shift+clic en otro) para seleccionar un fragmento"}
        </span>

        <div className="loop-buttons">
          <button type="button" disabled={!hasSelection} onClick={onToggleLoop}>
            {loopActive ? "⏹ Detener bucle" : "▶ Bucle fragmento"}
          </button>
          <button type="button" disabled={!hasSelection} onClick={onClearSelection}>
            Limpiar selección
          </button>
        </div>
      </div>
    </div>
  );
}
