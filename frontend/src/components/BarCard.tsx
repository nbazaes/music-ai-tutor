import { useState, type FormEvent } from "react";
import type { BarAnalysis } from "../api/types";

interface BarCardProps {
  bar: BarAnalysis;
  fallbackBpm: number;
  isSelected: boolean;
  isPlaying: boolean;
  isEditing: boolean;
  onSelect: (barNumber: number, shiftKey: boolean) => void;
  onStartEdit: (barNumber: number) => void;
  onCancelEdit: () => void;
  onSaveChord: (barNumber: number, userChord: string | null) => Promise<void>;
}

export function BarCard({
  bar,
  fallbackBpm,
  isSelected,
  isPlaying,
  isEditing,
  onSelect,
  onStartEdit,
  onCancelEdit,
  onSaveChord,
}: BarCardProps) {
  const [draftChord, setDraftChord] = useState(bar.user_chord ?? bar.selected_chord);
  const [saving, setSaving] = useState(false);

  const classes = ["bar-card"];
  if (isSelected) classes.push("selected");
  if (isPlaying) classes.push("playing");
  if (bar.user_chord) {
    classes.push("edited");
  } else if (bar.uncertain) {
    classes.push("uncertain");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    setSaving(true);
    try {
      const cleaned = draftChord.trim();
      await onSaveChord(bar.bar, cleaned ? cleaned : null);
    } finally {
      setSaving(false);
    }
  }

  const bassText = bar.bass_notes.length ? bar.bass_notes.slice(0, 3).join(", ") : "—";
  const notesText = bar.detected_notes.length ? bar.detected_notes.slice(0, 6).join(", ") : "—";

  return (
    <div
      className={classes.join(" ")}
      onClick={(e) => {
        if (isEditing) return;
        onSelect(bar.bar, e.shiftKey);
      }}
    >
      <div className="bar-top">
        <span>
          #{bar.bar} · {bar.start.toFixed(1)}s · {Math.round(bar.local_bpm || fallbackBpm)} BPM
        </span>
        <button
          type="button"
          title="Corregir acorde"
          onClick={(e) => {
            e.stopPropagation();
            setDraftChord(bar.user_chord ?? bar.selected_chord);
            onStartEdit(bar.bar);
          }}
        >
          ✎
        </button>
      </div>

      {isEditing ? (
        <form
          className="bar-edit-form"
          onSubmit={handleSubmit}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="text"
            value={draftChord}
            placeholder="Ej: Am6(add9)"
            autoFocus
            disabled={saving}
            onChange={(e) => setDraftChord(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                onCancelEdit();
              }
            }}
          />
          <button type="submit" disabled={saving}>
            OK
          </button>
        </form>
      ) : (
        <div className="bar-chord-row">
          <span className="bar-chord">{bar.user_chord ?? bar.selected_chord}</span>
          {bar.user_chord ? (
            <small>[editado]</small>
          ) : bar.uncertain ? (
            <small title={`Confianza baja (${Math.round(bar.confidence * 100)}%)`}>[?]</small>
          ) : null}
        </div>
      )}

      <div className="bar-notes">
        <strong>Bajo:</strong> {bassText} · <strong>Notas:</strong> {notesText}
      </div>

      <div className="conf-track">
        <div
          className={`conf-fill${bar.confidence < 0.58 ? " low" : ""}`}
          style={{ width: `${Math.round(bar.confidence * 100)}%` }}
        />
      </div>
    </div>
  );
}
