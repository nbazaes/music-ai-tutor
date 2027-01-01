import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Check, Copy, Send, Sparkles, Square, Volume2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { CompositionProject, UiChatMessage } from "../api/types";
import { useI18n } from "../i18n/I18nContext";
import {
  extractChordProgression,
  playProgression,
  stopProgression,
} from "../utils/chordSynth";

interface SoloTutorViewProps {
  messages: UiChatMessage[];
  sending: boolean;
  projects: CompositionProject[];
  selectedProjectId: string | null;
  includeOwnSongs: boolean;
  ownSongsReadyCount: number;
  onSelectProject: (projectId: string | null) => void;
  onToggleIncludeOwnSongs: (next: boolean) => void;
  onSend: (question: string) => Promise<void>;
  onReset: () => void;
}

export function SoloTutorView({
  messages,
  sending,
  projects,
  selectedProjectId,
  includeOwnSongs,
  ownSongsReadyCount,
  onSelectProject,
  onToggleIncludeOwnSongs,
  onSend,
  onReset,
}: SoloTutorViewProps) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [playingMsgIdx, setPlayingMsgIdx] = useState<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      stopProgression();
    };
  }, []);
  const lastMsg = messages[messages.length - 1];
  const isStreamingModel = sending && lastMsg?.role === "model";

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [messages, sending]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput("");
    await onSend(trimmed);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const trimmed = input.trim();
      if (!trimmed || sending) return;
      setInput("");
      void onSend(trimmed);
    }
  }

  async function handleCopy(content: string, idx: number) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIdx(idx);
      window.setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 1800);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <section className="solo-tutor-shell">
      <div className="surface-card solo-tutor-card">
        <div className="tutor-header">
          <div>
            <h2 className="tutor-title">{t.soloTutorTitle}</h2>
            <span className="tutor-context-pill">
              {includeOwnSongs && ownSongsReadyCount > 0
                ? t.compositionOwnCount(ownSongsReadyCount)
                : t.soloTutorContext}
            </span>
          </div>

          <button
            type="button"
            className="tutor-clear-btn"
            onClick={onReset}
            disabled={!messages.length}
          >
            {t.tutorClear}
          </button>
        </div>

        <div className="composition-bar">
          <label className="composition-check">
            <input
              type="checkbox"
              checked={includeOwnSongs}
              onChange={(e) => onToggleIncludeOwnSongs(e.target.checked)}
            />
            <span>{t.compositionIncludeOwn}</span>
          </label>

          {projects.length > 0 && (
            <select
              className="key-select"
              aria-label={t.projectsTitle}
              value={selectedProjectId ?? ""}
              onChange={(e) => onSelectProject(e.target.value || null)}
            >
              <option value="">{t.projectAllFilter}</option>
              {projects.map((p) => (
                <option key={p.project_id} value={p.project_id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="tutor-prompts">
          {t.soloQuickPrompts.map((item) => (
            <button
              key={item.id}
              type="button"
              className="prompt-chip"
              disabled={sending}
              onClick={() => void onSend(item.prompt)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="tutor-messages solo-tutor-messages" role="log" aria-live="polite">
          {messages.length === 0 ? (
            <div className="tutor-empty">
              <span className="tutor-empty-icon" aria-hidden="true">
                <Sparkles size={20} />
              </span>
              <h4>{t.soloTutorWelcomeTitle}</h4>
              <p>
                {ownSongsReadyCount === 0
                  ? `${t.soloTutorWelcomeBody} ${t.compositionNoOwnYet}.`
                  : t.soloTutorWelcomeBody}
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div key={idx} className={`chat-msg chat-msg-${msg.role}`}>
                {msg.role === "user" && (
                  <div className="chat-bubble-user">{msg.content}</div>
                )}

                {msg.role === "model" && (
                  <div className="chat-bubble-model">
                    <div className="md-body">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {msg.content}
                      </ReactMarkdown>
                      {isStreamingModel && idx === messages.length - 1 && (
                        <span className="streaming-cursor" aria-hidden="true" />
                      )}
                    </div>
                    {!(isStreamingModel && idx === messages.length - 1) && (() => {
                      const prog = extractChordProgression(msg.content);
                      const isPlayingThis = playingMsgIdx === idx;
                      return (
                        <div className="msg-actions">
                          {prog.length >= 2 && (
                            <button
                              type="button"
                              className={`msg-copy-btn msg-play-btn${isPlayingThis ? " active" : ""}`}
                              onClick={() => {
                                if (isPlayingThis) {
                                  stopProgression();
                                  setPlayingMsgIdx(null);
                                } else {
                                  setPlayingMsgIdx(idx);
                                  playProgression(prog, 0.9, (step) => {
                                    if (step === null) setPlayingMsgIdx(null);
                                  });
                                }
                              }}
                            >
                              {isPlayingThis ? (
                                <>
                                  <Square size={12} aria-hidden="true" />
                                  <span>{t.stopProgression}</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 size={13} aria-hidden="true" />
                                  <span>{t.playProgression(prog.join(" → "))}</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            className="msg-copy-btn"
                            onClick={() => void handleCopy(msg.content, idx)}
                          >
                            {copiedIdx === idx ? (
                              <>
                                <Check size={13} aria-hidden="true" />
                                <span>{t.copiedAnswer}</span>
                              </>
                            ) : (
                              <>
                                <Copy size={13} aria-hidden="true" />
                                <span>{t.copyAnswer}</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {msg.role === "error" && (
                  <div className="chat-bubble-error">{msg.content}</div>
                )}
              </div>
            ))
          )}

          {sending && !isStreamingModel && (
            <div className="typing-bubble" role="status">
              <span className="typing-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>{t.tutorThinking}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <form className="tutor-composer" onSubmit={handleSubmit}>
          <textarea
            className="tutor-textarea"
            rows={1}
            value={input}
            disabled={sending}
            placeholder={t.soloTutorPlaceholder}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button
            type="submit"
            className="tutor-send-btn"
            aria-label={t.tutorSend}
            title={t.tutorSend}
            disabled={sending || !input.trim()}
          >
            <Send size={16} aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
}
