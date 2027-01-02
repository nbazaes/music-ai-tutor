import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Check, Copy, Send, Sparkles, Square, Volume2, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { SongAnalysis, UiChatMessage } from "../api/types";
import { useI18n } from "../i18n/I18nContext";
import {
  extractChordProgression,
  playProgression,
  stopProgression,
} from "../utils/chordSynth";

interface TutorChatProps {
  analysis: SongAnalysis | null;
  startBar: number | null;
  endBar: number | null;
  messages: UiChatMessage[];
  sending: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onSend: (question: string) => Promise<void>;
  onReset: () => void;
}

export function TutorChat({
  analysis,
  startBar,
  endBar,
  messages,
  sending,
  mobileOpen = false,
  onCloseMobile,
  onSend,
  onReset,
}: TutorChatProps) {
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

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [messages, sending]);

  const disabled = !analysis || sending;
  const lastMsg = messages[messages.length - 1];
  const isStreamingModel = sending && lastMsg?.role === "model";

  const contextLabel = !analysis
    ? t.tutorNoSong
    : startBar !== null && endBar !== null
      ? t.tutorRangeContext(analysis.key.key, startBar, endBar)
      : t.tutorFullSong(analysis.key.key, analysis.bars.length);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || disabled) return;
    setInput("");
    await onSend(trimmed);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const trimmed = input.trim();
      if (!trimmed || disabled) return;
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
    <aside
      className={`surface-card tutor-pane${mobileOpen ? " mobile-open" : ""}`}
      aria-label={t.tutorTitle}
    >
      <div className="tutor-header">
        <div className="tutor-header-info">
          <h3 className="tutor-title">{t.tutorTitle}</h3>
          <span className="tutor-context-pill">{contextLabel}</span>
        </div>

        <div className="tutor-header-actions">
          <button
            type="button"
            className="tutor-clear-btn"
            onClick={onReset}
            disabled={!messages.length}
          >
            {t.tutorClear}
          </button>

          {onCloseMobile && (
            <button
              type="button"
              className="transport-icon-btn tutor-mobile-close"
              aria-label={t.closeTutor}
              title={t.closeTutor}
              onClick={onCloseMobile}
            >
              <X size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="tutor-prompts">
        {t.quickPrompts.map((item) => (
          <button
            key={item.id}
            type="button"
            className="prompt-chip"
            disabled={disabled}
            onClick={() => void onSend(item.prompt)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="tutor-messages" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="tutor-empty">
            <span className="tutor-empty-icon" aria-hidden="true">
              <Sparkles size={18} />
            </span>
            <h4>{t.tutorWelcomeTitle}</h4>
            <p>{t.tutorWelcomeBody}</p>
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
          disabled={disabled}
          placeholder={t.tutorPlaceholder}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button
          type="submit"
          className="tutor-send-btn"
          aria-label={t.tutorSend}
          title={t.tutorSend}
          disabled={disabled || !input.trim()}
        >
          <Send size={16} aria-hidden="true" />
        </button>
      </form>
    </aside>
  );
}
