import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  deleteSong,
  getHealth,
  getSongAnalysis,
  getSongAudioUrl,
  getSongStatus,
  listSongs,
  sendChatMessage,
  updateBarChord,
  updateSongKey,
  uploadSong,
} from "./api/client";
import type {
  ChatMessage,
  HealthResponse,
  SongAnalysis,
  SongSummary,
  UiChatMessage,
} from "./api/types";
import { AudioPlayerBar, type SelectionBounds } from "./components/AudioPlayerBar";
import { BarGrid } from "./components/BarGrid";
import { SectionPills } from "./components/SectionPills";
import { SongMetaBar } from "./components/SongMetaBar";
import { StatusBanner } from "./components/StatusBanner";
import { TopBar } from "./components/TopBar";
import { TutorChat } from "./components/TutorChat";

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<SongAnalysis | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);

  const [startBar, setStartBar] = useState<number | null>(null);
  const [endBar, setEndBar] = useState<number | null>(null);
  const [loopActive, setLoopActive] = useState(false);
  const [playingBar, setPlayingBar] = useState<number | null>(null);
  const [editingBar, setEditingBar] = useState<number | null>(null);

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
      // ignore if backend is unreachable; TopBar already indicates backend status
    }
  }, []);

  useEffect(() => {
    let active = true;
    getHealth()
      .then((res) => {
        if (!active) return;
        setHealth(res);
        setHealthError(false);
      })
      .catch(() => {
        if (!active) return;
        setHealthError(true);
      });
    void refreshSongs();
    return () => {
      active = false;
      stopPolling();
    };
  }, [refreshSongs, stopPolling]);

  const selectionBounds = useMemo<SelectionBounds | null>(() => {
    if (!analysis || startBar === null || endBar === null) return null;
    const startObj = analysis.bars.find((b) => b.bar === startBar);
    const endObj = analysis.bars.find((b) => b.bar === endBar);
    if (!startObj || !endObj) return null;
    return { start: startObj.start, end: endObj.end };
  }, [analysis, startBar, endBar]);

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
      setEditingBar(null);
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
          setStatusMessage("Esta canción todavía se está analizando o tuvo un error.");
          setStatusIsError(false);
          pollStatus(songId, loadSong);
        } else {
          setStatusMessage(err instanceof Error ? err.message : "No se pudo cargar la canción.");
          setStatusIsError(true);
        }
      }
    },
    [pollStatus, stopPolling],
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      setStatusMessage(`Subiendo ${file.name}…`);
      setStatusIsError(false);
      try {
        const job = await uploadSong(file);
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
        setStatusMessage(err instanceof Error ? `Error al subir: ${err.message}` : "Error al subir.");
        setStatusIsError(true);
      }
    },
    [loadSong, pollStatus, refreshSongs],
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
          setLoopActive(false);
          setPlayingBar(null);
          setChatMessages([]);
        }
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : "Error al eliminar canción.");
        setStatusIsError(true);
      }
    },
    [refreshSongs, selectedSongId, stopPolling],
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

  const handleSelectBar = useCallback(
    (barNumber: number, shiftKey: boolean) => {
      if (shiftKey && startBar !== null) {
        const nextStart = Math.min(startBar, barNumber);
        const nextEnd = Math.max(endBar ?? startBar, barNumber);
        handleSelectRange(nextStart, nextEnd);
      } else if (startBar === barNumber && endBar === barNumber) {
        setStartBar(null);
        setEndBar(null);
        setLoopActive(false);
      } else {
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
    const t = audio.currentTime;

    if (loopActive && selectionBounds && t >= selectionBounds.end - 0.04) {
      audio.currentTime = selectionBounds.start;
      if (audio.paused) {
        void audio.play().catch(() => {});
      }
    }

    if (!analysis) return;
    const active = analysis.bars.find((b) => t >= b.start && t < b.end);
    setPlayingBar(active ? active.bar : null);
  }, [analysis, loopActive, selectionBounds]);

  const handleSaveBarChord = useCallback(
    async (barNumber: number, userChord: string | null) => {
      if (!selectedSongId) return;
      try {
        const updated = await updateBarChord(selectedSongId, barNumber, userChord);
        setAnalysis(updated);
        setEditingBar(null);
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : "No se pudo guardar el acorde.");
        setStatusIsError(true);
      }
    },
    [selectedSongId],
  );

  const handleChangeKey = useCallback(
    async (newKey: string) => {
      if (!selectedSongId || !newKey) return;
      try {
        const updated = await updateSongKey(selectedSongId, newKey);
        setAnalysis(updated);
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : "No se pudo actualizar la tonalidad.");
        setStatusIsError(true);
      }
    },
    [refreshSongs, selectedSongId],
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
        const detail =
          err instanceof ApiError
            ? err.detail
            : "No se pudo conectar con la API. Comprueba que el backend FastAPI esté activo.";
        setChatMessages((prev) => [...prev, { role: "error", content: detail }]);
      } finally {
        setChatSending(false);
      }
    },
    [chatMessages, endBar, selectedSongId, startBar],
  );

  return (
    <div>
      <TopBar
        songs={songs}
        selectedSongId={selectedSongId}
        health={health}
        healthError={healthError}
        onSelectSong={(id) => void loadSong(id)}
        onUploadFile={(file) => void handleUploadFile(file)}
        onDeleteSong={(id) => void handleDeleteSong(id)}
      />

      <StatusBanner message={statusMessage} isError={statusIsError} />

      <main className="workspace">
        <section className="panel">
          {!analysis ? (
            <div>
              <h2>Sube o selecciona una canción para empezar</h2>
              <p>
                Este frontend React consume exclusivamente la API REST (<code>/api/v1</code>) del
                backend desacoplado.
              </p>
            </div>
          ) : (
            <>
              <SongMetaBar analysis={analysis} onChangeKey={(k) => void handleChangeKey(k)} />

              <AudioPlayerBar
                audioRef={audioRef}
                audioUrl={getSongAudioUrl(analysis.song_id)}
                startBar={startBar}
                endBar={endBar}
                selectionBounds={selectionBounds}
                loopActive={loopActive}
                onTimeUpdate={handleTimeUpdate}
                onToggleLoop={handleToggleLoop}
                onClearSelection={handleClearSelection}
              />

              <SectionPills bars={analysis.bars} onSelectRange={handleSelectRange} />

              <BarGrid
                bars={analysis.bars}
                fallbackBpm={analysis.bpm}
                startBar={startBar}
                endBar={endBar}
                playingBar={playingBar}
                editingBar={editingBar}
                onSelectBar={handleSelectBar}
                onStartEdit={setEditingBar}
                onCancelEdit={() => setEditingBar(null)}
                onSaveChord={handleSaveBarChord}
              />
            </>
          )}
        </section>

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
