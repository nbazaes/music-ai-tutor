import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { SongAnalysis, UiChatMessage } from "../api/types";
import { QUICK_PROMPTS } from "../constants/music";

interface TutorChatProps {
  analysis: SongAnalysis | null;
  startBar: number | null;
  endBar: number | null;
  messages: UiChatMessage[];
  sending: boolean;
  onSend: (question: string) => Promise<void>;
  onReset: () => void;
}

export function TutorChat({
  analysis,
  startBar,
  endBar,
  messages,
  sending,
  onSend,
  onReset,
}: TutorChatProps) {
  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const disabled = !analysis || sending;

  const contextLabel = !analysis
    ? "Sin canción cargada"
    : startBar !== null && endBar !== null
      ? `${analysis.key.key} · Compases ${startBar}–${endBar}`
      : `${analysis.key.key} · Canción completa (${analysis.bars.length} compases)`;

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

  return (
    <aside className="panel chat-pane">
      <div className="chat-header">
        <div>
          <h3>Tutor de Armonía</h3>
          <p className="chat-context">{contextLabel}</p>
        </div>
        <button type="button" onClick={onReset} disabled={!messages.length}>
          Limpiar
        </button>
      </div>

      <div className="quick-prompts">
        {QUICK_PROMPTS.map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={disabled}
            onClick={() => void onSend(item.prompt)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="chat-messages">
        {messages.length === 0 ? (
          <div className="msg msg-system">
            Selecciona una canción y un rango de compases para preguntar sobre su armonía.
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div key={idx} className={`msg msg-${msg.role}`}>
              {msg.content}
            </div>
          ))
        )}
        {sending && <div className="msg msg-system">Consultando al tutor…</div>}
        <div ref={messagesEndRef} />
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <textarea
          rows={2}
          value={input}
          disabled={disabled}
          placeholder="Pregunta sobre los acordes seleccionados…"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button type="submit" disabled={disabled || !input.trim()}>
          Enviar
        </button>
      </form>
    </aside>
  );
}
