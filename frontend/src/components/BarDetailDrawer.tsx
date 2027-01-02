import { useEffect, useState, type FormEvent } from "react";
import { Check, HelpCircle, MessageSquare, Pencil, RotateCcw, Volume2, X } from "lucide-react";
import type { BarAnalysis } from "../api/types";
import { useI18n } from "../i18n/I18nContext";
import { playChord } from "../utils/chordSynth";

interface BarDetailDrawerProps {
  bar: BarAnalysis;
  fallbackBpm: number;
  onClose: () => void;
  onSaveChord: (barNumber: number, userChord: string | null) => Promise<void>;
  onAskAboutBar: (bar: BarAnalysis) => void;
}

function formatSec(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(1).padStart(4, "0");
  return `${mins}:${secs}`;
}

export function BarDetailDrawer({
  bar,
  fallbackBpm,
  onClose,
  onSaveChord,
  onAskAboutBar,
}: BarDetailDrawerProps) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draftChord, setDraftChord] = useState(bar.user_chord ?? bar.selected_chord);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEditing(false);
    setDraftChord(bar.user_chord ?? bar.selected_chord);
  }, [bar.bar, bar.user_chord, bar.selected_chord]);

  const activeChord = bar.user_chord ?? bar.selected_chord;
  const confPct = Math.round(bar.confidence * 100);
  const bpm = Math.round(bar.local_bpm || fallbackBpm);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const cleaned = draftChord.trim();
      await onSaveChord(bar.bar, cleaned ? cleaned : null);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleApplyCandidate(chordName: string) {
    setSaving(true);
    try {
      await onSaveChord(bar.bar, chordName);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleResetChord() {
    setSaving(true);
    try {
      await onSaveChord(bar.bar, null);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  const alternativeCandidates = bar.chord_candidates
    .filter((c) => c.chord !== activeChord)
    .slice(0, 4);

  const isUncertain =
    !bar.user_chord && (bar.uncertain || bar.chords.some((sc) => sc.uncertain));

  const uncertaintyText = (() => {
    if (!isUncertain) return null;
    const topAlts = alternativeCandidates.slice(0, 2);
    if (topAlts.length > 0) {
      const formatted = topAlts
        .map((c) => `${c.chord} (${Math.round(c.score * 100)}%)`)
        .join(", ");
      return t.uncertainDetailWithCandidates(confPct, formatted);
    }
    return t.uncertainDetailLowConf(confPct);
  })();

  return (
    <section className="surface-card bar-detail-drawer" aria-label={t.detailTitle(bar.bar)}>
      <div className="bar-detail-header">
        <div className="bar-detail-identity">
          <span className="bar-detail-num tabular">#{bar.bar}</span>
          <h3 className="bar-detail-chord">{activeChord}</h3>
          {bar.roman_numeral && (
            <span className="bar-roman detail tabular" title={t.romanLabel}>
              {bar.roman_numeral}
            </span>
          )}
          <span className="meta-chip" style={{ textTransform: "capitalize" }}>
            {bar.section}
          </span>
          <span className="bar-detail-time tabular">
            {formatSec(bar.start)}–{formatSec(bar.end)} · {bpm} BPM · {confPct}%
          </span>
        </div>

        <div className="bar-detail-actions">
          <button
            type="button"
            className="btn-secondary-sm"
            title={t.listenChord}
            onClick={() => playChord(activeChord)}
          >
            <Volume2 size={14} aria-hidden="true" />
            <span>{t.listenChord}</span>
          </button>

          <button
            type="button"
            className="btn-secondary-sm"
            onClick={() => onAskAboutBar(bar)}
          >
            <MessageSquare size={14} aria-hidden="true" />
            <span>{t.askAboutBar}</span>
          </button>

          <button
            type="button"
            className="btn-secondary-sm"
            onClick={() => {
              setDraftChord(activeChord);
              setEditing((prev) => !prev);
            }}
          >
            <Pencil size={14} aria-hidden="true" />
            <span>{t.editChord}</span>
          </button>

          <button
            type="button"
            className="transport-icon-btn"
            aria-label={t.closeDetail}
            title={t.closeDetail}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {isUncertain && uncertaintyText && (
        <div className="bar-uncertain-callout" role="note">
          <HelpCircle size={16} className="bar-uncertain-callout-icon" aria-hidden="true" />
          <div className="bar-uncertain-callout-body">
            <strong className="bar-uncertain-callout-title">{t.uncertainDetailTitle}</strong>
            <span>{uncertaintyText}</span>
          </div>
        </div>
      )}

      {editing && (
        <form className="bar-edit-inline" onSubmit={handleSubmit}>
          <input
            type="text"
            className="bar-edit-input"
            value={draftChord}
            placeholder={t.chordPlaceholder}
            autoFocus
            disabled={saving}
            onChange={(e) => setDraftChord(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setEditing(false);
              }
            }}
          />
          <button type="submit" className="btn-primary" disabled={saving}>
            <Check size={15} aria-hidden="true" />
            <span>{t.save}</span>
          </button>
          {bar.user_chord && (
            <button
              type="button"
              className="btn-ghost-sm"
              disabled={saving}
              onClick={() => void handleResetChord()}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{t.resetChord}</span>
            </button>
          )}
          <button
            type="button"
            className="btn-ghost-sm"
            disabled={saving}
            onClick={() => setEditing(false)}
          >
            {t.cancel}
          </button>
        </form>
      )}

      <div className="bar-detail-grid">
        <div className="detail-block">
          <span className="detail-label">{t.detailBass}</span>
          <div className="note-chips">
            {bar.bass_notes.length > 0 ? (
              bar.bass_notes.slice(0, 4).map((note, idx) => (
                <span key={`${note}-${idx}`} className="note-chip bass tabular">
                  {note}
                </span>
              ))
            ) : (
              <span className="bar-detail-time">{t.detailNone}</span>
            )}
          </div>
        </div>

        <div className="detail-block">
          <span className="detail-label">{t.detailNotes}</span>
          <div className="note-chips">
            {bar.detected_notes.length > 0 ? (
              bar.detected_notes.slice(0, 8).map((note, idx) => (
                <span key={`${note}-${idx}`} className="note-chip tabular">
                  {note}
                </span>
              ))
            ) : (
              <span className="bar-detail-time">{t.detailNone}</span>
            )}
          </div>
        </div>

        <div className="detail-block">
          <span className="detail-label">{t.detailSubChords}</span>
          <div className="note-chips">
            {bar.chords.length > 1 ? (
              bar.chords.map((sub, idx) => (
                <span key={`${sub.chord}-${idx}`} className="note-chip tabular">
                  {sub.chord}
                  {sub.roman_numeral ? ` · ${sub.roman_numeral}` : ""} (
                  {Math.round(sub.confidence * 100)}%)
                </span>
              ))
            ) : (
              <span className="bar-detail-time">{t.detailNoSubChords}</span>
            )}
          </div>
        </div>

        <div className="detail-block">
          <span className="detail-label">{t.detailCandidates}</span>
          <div className="note-chips">
            {alternativeCandidates.length > 0 ? (
              alternativeCandidates.map((cand, idx) => (
                <button
                  key={`${cand.chord}-${idx}`}
                  type="button"
                  className="candidate-chip"
                  disabled={saving}
                  onClick={() => void handleApplyCandidate(cand.chord)}
                >
                  <span>{cand.chord}</span>
                  <span className="candidate-score tabular">
                    {Math.round(cand.score * 100)}%
                  </span>
                </button>
              ))
            ) : (
              <span className="bar-detail-time">{t.detailNone}</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
