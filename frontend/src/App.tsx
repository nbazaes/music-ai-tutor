import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Music2, Upload } from "lucide-react";
import {
  ApiError,
  deleteSong,
  getConnectionConfig,
  getHealth,
  getSettings,
  getSongAnalysis,
  getSongAudioUrl,
  getSongStatus,
  listSongs,
  sendChatMessage,
  setConnectionConfig,
  updateBarChord,
  updateSongKey,
  uploadSong,
} from "./api/client";
import type {
  BarAnalysis,
  ChatMessage,
  ConnectionConfig,
  HealthResponse,
  PublicSettings,
  SongAnalysis,
  SongSummary,
  UiChatMessage,
} from "./api/types";
import { AudioPlayerBar, type SelectionBounds } from "./components/AudioPlayerBar";
import { BarDetailDrawer } from "./components/BarDetailDrawer";
import { BarGrid } from "./components/BarGrid";
import { SettingsModal } from "./components/SettingsModal";
import { SongMetaBar } from "./components/SongMetaBar";
import { StatusBanner } from "./components/StatusBanner";
import { TopBar } from "./components/TopBar";
import { TutorChat } from "./components/TutorChat";
import { useI18n } from "./i18n/I18nContext";

export function App() {
  const { locale, t } = useI18n();

  const [connection, setConnection] = useState<ConnectionConfig>(() => getConnectionConfig());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<SongAnalysis | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);

  const [startBar, setStartBar] = useState<number | null>(null);
  const [endBar, setEndBar] = useState<number | null>(null);
  const [inspectedBar, setInspectedBar] = useState<number | null>(null);
  const [loopActive, setLoopActive] = useState(false);
  const [playingBar, setPlayingBar] = useState<number | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);

  const [chatMessages, setChatMessages] = useState<UiChatMessage[]>([]);
  const [chatSending, setChatSending] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refreshSongs = useCallback(async () => {
    try {
      const data = await listSongs();
      setSongs(data);
    } catch {
      // ignore if backend is unreachable; Settings popover shows status
    }
  }, []);

  const refreshBackend = useCallback(async () => {
    try {
      const [h, cfg] = await Promise.all([getHealth(), getSettings().catch(() => null)]);
      setHealth(h);
      setHealthError(false);
      if (cfg) setSettings(cfg);
    } catch {
      setHealth(null);
      setHealthError(true);
      setSettings(null);
    }
    await refreshSongs();
  }, [refreshSongs]);

  useEffect(() => {
    void refreshBackend();
    return () => {
      stopPolling();
    };
  }, [connection, refreshBackend, stopPolling]);

  const handleConnectionChange = useCallback(
    (next: ConnectionConfig) => {
      stopPolling();
      const saved = setConnectionConfig(next);
      setConnection(saved);
      setSelectedSongId(null);
      setAnalysis(null);
      setSongs([]);
      setChatMessages([]);
      setStatusMessage(null);
    },
    [stopPolling],
  );

  const handleSettingsUpdated = useCallback((next: PublicSettings) => {
    setSettings(next);
    void getHealth()
      .then((h) => {
        setHealth(h);
        setHealthError(false);
      })
      .catch(() => {});
  }, []);

  const selectionBounds = useMemo<SelectionBounds | null>(() => {
    if (!analysis || startBar === null || endBar === null) return null;
    const startObj = analysis.bars.find((b) => b.bar === startBar);
    const endObj = analysis.bars.find((b) => b.bar === endBar);
    if (!startObj || !endObj) return null;
    return { start: startObj.start, end: endObj.end };
  }, [analysis, startBar, endBar]);

  const inspectedBarObj = useMemo<BarAnalysis | null>(() => {
    if (!analysis || inspectedBar === null) return null;
    return analysis.bars.find((b) => b.bar === inspectedBar) ?? null;
  }, [analysis, inspectedBar]);

  const jumpToTime = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (audio && audio.readyState >= 1) {
      audio.currentTime = seconds;
    }
  }, []);

  const pollStatus = useCallback(
    (songId: string, onReady: (id: string) => Promise<void>) => {
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const st = await getSongStatus(songId);
          if (st.status === "ready") {
            stopPolling();
            setStatusMessage(null);
            setStatusIsError(false);
            await refreshSongs();
            await onReady(songId);
          } else if (st.status === "error") {
            stopPolling();
            setStatusMessage(`Error: ${st.error || st.progress}`);
            setStatusIsError(true);
            await refreshSongs();
          } else {
            setStatusMessage(`${st.filename}: ${st.progress || st.status}`);
            setStatusIsError(false);
          }
        } catch {
          // retry on next tick
        }
      }, 1500);
    },
    [refreshSongs, stopPolling],
  );

  const loadSong = useCallback(
    async (songId: string) => {
      stopPolling();
      setLoopActive(false);
      setSelectedSongId(songId);
      setStartBar(null);
      setEndBar(null);
      setInspectedBar(null);
      setPlayingBar(null);
      setChatMessages([]);

      try {
        const data = await getSongAnalysis(songId);
        setAnalysis(data);
        setStatusMessage(null);
        setStatusIsError(false);
      } catch (err) {
        setAnalysis(null);
        if (err instanceof ApiError && err.status === 404) {
          setStatusMessage(t.analyzingOrError);
          setStatusIsError(false);
          pollStatus(songId, loadSong);
        } else {
          setStatusMessage(err instanceof Error ? err.message : t.loadError);
          setStatusIsError(true);
        }
      }
    },
    [pollStatus, stopPolling, t.analyzingOrError, t.loadError],
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      setStatusMessage(t.uploadingFile(file.name));
      setStatusIsError(false);
      try {
        const job = await uploadSong(file, {
          profile: settings?.analysis_profile,
        });
        await refreshSongs();
        setSelectedSongId(job.song_id);
        if (job.status === "ready") {
          await loadSong(job.song_id);
        } else {
          setAnalysis(null);
          setStatusMessage(`${job.filename}: ${job.progress}`);
          pollStatus(job.song_id, loadSong);
        }
      } catch (err) {
        setStatusMessage(
          err instanceof Error ? t.uploadError(err.message) : t.uploadError(""),
        );
        setStatusIsError(true);
      }
    },
    [loadSong, pollStatus, refreshSongs, settings?.analysis_profile, t],
  );

  const handleDeleteSong = useCallback(
    async (songId: string) => {
      try {
        stopPolling();
        await deleteSong(songId);
        if (selectedSongId === songId) {
          setSelectedSongId(null);
          setAnalysis(null);
          setStartBar(null);
          setEndBar(null);
          setInspectedBar(null);
          setLoopActive(false);
          setPlayingBar(null);
          setChatMessages([]);
        }
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : t.deleteError);
        setStatusIsError(true);
      }
    },
    [refreshSongs, selectedSongId, stopPolling, t.deleteError],
  );

  const handleSelectRange = useCallback(
    (newStart: number, newEnd: number) => {
      setStartBar(newStart);
      setEndBar(newEnd);
      const startObj = analysis?.bars.find((b) => b.bar === newStart);
      if (startObj) jumpToTime(startObj.start);
    },
    [analysis, jumpToTime],
  );

  const handleJumpToBar = useCallback(
    (barNumber: number) => {
      const target = analysis?.bars.find((b) => b.bar === barNumber);
      if (!target) return;
      jumpToTime(target.start);
      setPlayingBar(barNumber);
    },
    [analysis, jumpToTime],
  );

  const handleSelectBar = useCallback(
    (barNumber: number, shiftKey: boolean) => {
      if (shiftKey && startBar !== null) {
        const nextStart = Math.min(startBar, barNumber);
        const nextEnd = Math.max(endBar ?? startBar, barNumber);
        handleSelectRange(nextStart, nextEnd);
        setInspectedBar(barNumber);
      } else {
        setInspectedBar((prev) => (prev === barNumber ? null : barNumber));
        handleSelectRange(barNumber, barNumber);
      }
    },
    [endBar, handleSelectRange, startBar],
  );

  const handleToggleLoop = useCallback(() => {
    const audio = audioRef.current;
    if (!selectionBounds || !audio) return;
    if (loopActive) {
      setLoopActive(false);
      audio.pause();
    } else {
      setLoopActive(true);
      audio.currentTime = selectionBounds.start;
      void audio.play().catch(() => {});
    }
  }, [loopActive, selectionBounds]);

  const handleClearSelection = useCallback(() => {
    setLoopActive(false);
    setStartBar(null);
    setEndBar(null);
  }, []);

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const tNow = audio.currentTime;

    if (loopActive && selectionBounds && tNow >= selectionBounds.end - 0.04) {
      audio.currentTime = selectionBounds.start;
      if (audio.paused) {
        void audio.play().catch(() => {});
      }
    }

    if (!analysis) return;
    const active = analysis.bars.find((b) => tNow >= b.start && tNow < b.end);
    setPlayingBar(active ? active.bar : null);
  }, [analysis, loopActive, selectionBounds]);

  const handleSaveBarChord = useCallback(
    async (barNumber: number, userChord: string | null) => {
      if (!selectedSongId) return;
      try {
        const updated = await updateBarChord(selectedSongId, barNumber, userChord);
        setAnalysis(updated);
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : t.saveChordError);
        setStatusIsError(true);
      }
    },
    [selectedSongId, t.saveChordError],
  );

  const handleChangeKey = useCallback(
    async (newKey: string) => {
      if (!selectedSongId || !newKey) return;
      try {
        const updated = await updateSongKey(selectedSongId, newKey);
        setAnalysis(updated);
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : t.saveKeyError);
        setStatusIsError(true);
      }
    },
    [refreshSongs, selectedSongId, t.saveKeyError],
  );

  const handleSendChat = useCallback(
    async (question: string) => {
      if (!selectedSongId || !question.trim()) return;
      const priorHistory: ChatMessage[] = chatMessages
        .filter((m): m is ChatMessage => m.role === "user" || m.role === "model")
        .map((m) => ({ role: m.role, content: m.content }));

      setChatMessages((prev) => [...prev, { role: "user", content: question }]);
      setChatSending(true);

      try {
        const response = await sendChatMessage(selectedSongId, {
          question,
          start_bar: startBar,
          end_bar: endBar,
          history: priorHistory,
        });
        setChatMessages((prev) => [...prev, { role: "model", content: response.answer }]);
      } catch (err) {
        const detail = err instanceof ApiError ? err.detail : t.chatNetworkError;
        setChatMessages((prev) => [...prev, { role: "error", content: detail }]);
      } finally {
        setChatSending(false);
      }
    },
    [chatMessages, endBar, selectedSongId, startBar, t.chatNetworkError],
  );

  const handleAskAboutBar = useCallback(
    (bar: BarAnalysis) => {
      const chord = bar.user_chord ?? bar.selected_chord;
      setStartBar(bar.bar);
      setEndBar(bar.bar);
      const q =
        locale === "en"
          ? `Explain bar #${bar.bar} (${chord}) in context: what is its harmonic function and how do the detected notes relate to it?`
          : `Explícame el compás #${bar.bar} (${chord}) en contexto: ¿cuál es su función armónica y cómo encajan las notas detectadas?`;
      void handleSendChat(q);
    },
    [handleSendChat, locale],
  );

  function handleEmptyUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void handleUploadFile(file);
    event.target.value = "";
  }

  return (
    <div className="app-shell">
      <TopBar
        songs={songs}
        selectedSongId={selectedSongId}
        health={health}
        healthError={healthError}
        connection={connection}
        onOpenSettings={() => setSettingsOpen(true)}
        onSelectSong={(id) => void loadSong(id)}
        onUploadFile={(file) => void handleUploadFile(file)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        health={health}
        healthError={healthError}
        settings={settings}
        connection={connection}
        autoFollow={autoFollow}
        selectedSongId={selectedSongId}
        onToggleAutoFollow={setAutoFollow}
        onConnectionChange={handleConnectionChange}
        onSettingsUpdated={handleSettingsUpdated}
        onDeleteSong={(id) => void handleDeleteSong(id)}
      />

      <StatusBanner message={statusMessage} isError={statusIsError} />

      <main className="workspace">
        <div className="studio-column">
          {!analysis ? (
            <section className="surface-card empty-studio">
              <span className="empty-icon-wrap" aria-hidden="true">
                <Music2 size={26} />
              </span>
              <h2>{t.emptyTitle}</h2>
              <p>{t.emptyBody}</p>
              <label className="btn-primary">
                <Upload size={16} aria-hidden="true" />
                <span>{t.emptyCta}</span>
                <input
                  type="file"
                  accept=".mp3,.wav,.flac,.ogg,.m4a,.aac,.opus,audio/*"
                  hidden
                  onChange={handleEmptyUpload}
                />
              </label>
              <span className="empty-hint">{t.emptyHint}</span>
            </section>
          ) : (
            <>
              <SongMetaBar
                analysis={analysis}
                startBar={startBar}
                endBar={endBar}
                playingBar={playingBar}
                onChangeKey={(k) => void handleChangeKey(k)}
                onSelectRange={handleSelectRange}
              />

              <BarGrid
                bars={analysis.bars}
                startBar={startBar}
                endBar={endBar}
                inspectedBar={inspectedBar}
                playingBar={playingBar}
                autoFollow={autoFollow}
                onToggleAutoFollow={setAutoFollow}
                onSelectBar={handleSelectBar}
              />

              {inspectedBarObj && (
                <BarDetailDrawer
                  bar={inspectedBarObj}
                  fallbackBpm={analysis.bpm}
                  onClose={() => setInspectedBar(null)}
                  onSaveChord={handleSaveBarChord}
                  onAskAboutBar={handleAskAboutBar}
                />
              )}

              <AudioPlayerBar
                audioRef={audioRef}
                audioUrl={getSongAudioUrl(analysis.song_id)}
                durationHint={analysis.duration}
                bars={analysis.bars}
                startBar={startBar}
                endBar={endBar}
                playingBar={playingBar}
                selectionBounds={selectionBounds}
                loopActive={loopActive}
                onTimeUpdate={handleTimeUpdate}
                onToggleLoop={handleToggleLoop}
                onClearSelection={handleClearSelection}
                onJumpToBar={handleJumpToBar}
              />
            </>
          )}
        </div>

        <TutorChat
          analysis={analysis}
          startBar={startBar}
          endBar={endBar}
          messages={chatMessages}
          sending={chatSending}
          onSend={handleSendChat}
          onReset={() => setChatMessages([])}
        />
      </main>
    </div>
  );
}

export default App;
