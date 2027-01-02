import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessageSquareText } from "lucide-react";
import {
  ApiError,
  clearGeneralChatHistory,
  clearSongChatHistory,
  createProject,
  deleteProject,
  deleteSong,
  getConnectionConfig,
  getGeneralChatHistory,
  getHealth,
  getSettings,
  getSongAnalysis,
  getSongAudioUrl,
  getSongChatHistory,
  getSongStatus,
  getSongStems,
  listProjects,
  listSongs,
  setConnectionConfig,
  streamChatMessage,
  streamGeneralChatMessage,
  updateBarChord,
  updateSongKey,
  updateSongMeta,
  uploadSong,
} from "./api/client";
import type {
  BarAnalysis,
  ChatMessage,
  CompositionProject,
  ConnectionConfig,
  CreateProjectRequest,
  HealthResponse,
  PublicSettings,
  SongAnalysis,
  SongCategory,
  SongSummary,
  StemName,
  UiChatMessage,
  UpdateSongMetaRequest,
} from "./api/types";
import { AnalysisModal, type ActiveAnalysisState } from "./components/AnalysisModal";
import { AudioPlayerBar, type SelectionBounds } from "./components/AudioPlayerBar";
import { BarDetailDrawer } from "./components/BarDetailDrawer";
import { BarGrid } from "./components/BarGrid";
import { EntryMenu, type AppView } from "./components/EntryMenu";
import { LibraryView } from "./components/LibraryView";
import { SettingsModal } from "./components/SettingsModal";
import { SoloTutorView } from "./components/SoloTutorView";
import { SongMetaBar } from "./components/SongMetaBar";
import { StatusBanner } from "./components/StatusBanner";
import { TopBar } from "./components/TopBar";
import { TutorChat } from "./components/TutorChat";
import { UploadView } from "./components/UploadView";
import { useI18n } from "./i18n/I18nContext";

export function App() {
  const { locale, t } = useI18n();

  const [view, setView] = useState<AppView>("menu");
  const [connection, setConnection] = useState<ConnectionConfig>(() => getConnectionConfig());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [projects, setProjects] = useState<CompositionProject[]>([]);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<SongAnalysis | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [activeAnalysis, setActiveAnalysis] = useState<ActiveAnalysisState | null>(null);
  const [analysisMinimized, setAnalysisMinimized] = useState(false);

  const [startBar, setStartBar] = useState<number | null>(null);
  const [endBar, setEndBar] = useState<number | null>(null);
  const [inspectedBar, setInspectedBar] = useState<number | null>(null);
  const [loopActive, setLoopActive] = useState(false);
  const [playingBar, setPlayingBar] = useState<number | null>(null);
  const [playingTime, setPlayingTime] = useState<number | null>(null);
  const [availableStems, setAvailableStems] = useState<StemName[]>([]);
  const [autoFollow, setAutoFollow] = useState(true);

  const [chatMessages, setChatMessages] = useState<UiChatMessage[]>([]);
  const [chatSending, setChatSending] = useState(false);
  const [mobileTutorOpen, setMobileTutorOpen] = useState(false);

  const [soloChatMessages, setSoloChatMessages] = useState<UiChatMessage[]>([]);
  const [soloChatSending, setSoloChatSending] = useState(false);
  const [soloProjectId, setSoloProjectId] = useState<string | null>(null);
  const [soloIncludeOwnSongs, setSoloIncludeOwnSongs] = useState(true);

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
      const [songData, projectData] = await Promise.all([
        listSongs(),
        listProjects().catch(() => [] as CompositionProject[]),
      ]);
      setSongs(songData);
      setProjects(projectData);
    } catch {
      // ignore if backend is unreachable; Settings shows status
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
      setStatusIsError(false);
      setActiveAnalysis(null);
      setAnalysisMinimized(false);
      setView((prev) => (prev === "studio" ? "menu" : prev));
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

  useEffect(() => {
    let cancelled = false;
    void getGeneralChatHistory(soloProjectId)
      .then((res) => {
        if (!cancelled) {
          setSoloChatMessages(res.messages);
        }
      })
      .catch(() => {
        // ignore if backend unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [connection, soloProjectId]);

  const pollStatus = useCallback(
    (songId: string, onReady: (id: string) => Promise<void>) => {
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const st = await getSongStatus(songId);
          if (st.status === "ready") {
            stopPolling();
            setActiveAnalysis(null);
            setAnalysisMinimized(false);
            setStatusMessage(null);
            setStatusIsError(false);
            await refreshSongs();
            await onReady(songId);
          } else if (st.status === "error") {
            stopPolling();
            setActiveAnalysis((prev) => ({
              songId,
              filename: st.filename,
              message: st.error || st.progress,
              progressPct: null,
              stage: "error",
              isError: true,
              startedAt: prev?.startedAt ?? Date.now(),
            }));
            await refreshSongs();
          } else {
            setActiveAnalysis((prev) => ({
              songId,
              filename: st.filename,
              message: st.progress || st.status,
              progressPct:
                typeof st.progress_pct === "number" ? st.progress_pct : prev?.progressPct ?? null,
              stage: st.stage ?? prev?.stage ?? null,
              isError: false,
              startedAt: prev?.startedAt ?? Date.now(),
            }));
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
      setLoopActive(false);
      setSelectedSongId(songId);
      setStartBar(null);
      setEndBar(null);
      setInspectedBar(null);
      setPlayingBar(null);
      setPlayingTime(null);
      setAvailableStems([]);
      setChatMessages([]);

      try {
        const [data, stemsRes, historyRes] = await Promise.all([
          getSongAnalysis(songId),
          getSongStems(songId).catch(() => ({ available: false, stems: [] as StemName[] })),
          getSongChatHistory(songId).catch(() => ({ scope_id: `song:${songId}`, messages: [] })),
        ]);
        setAnalysis(data);
        setAvailableStems(stemsRes.available ? stemsRes.stems : []);
        setChatMessages(historyRes.messages);
        setStatusMessage(null);
        setStatusIsError(false);
        setView("studio");
      } catch (err) {
        setAnalysis(null);
        if (err instanceof ApiError && err.status === 404) {
          const matching = songs.find((s) => s.song_id === songId);
          setAnalysisMinimized(false);
          setActiveAnalysis({
            songId,
            filename: matching?.filename ?? songId,
            message: matching?.progress || t.analyzingOrError,
            progressPct:
              typeof matching?.progress_pct === "number" ? matching.progress_pct : 10,
            stage: matching?.stage ?? "starting",
            isError: false,
            startedAt: Date.now(),
          });
          pollStatus(songId, loadSong);
        } else {
          setStatusMessage(err instanceof Error ? err.message : t.loadError);
          setStatusIsError(true);
        }
      }
    },
    [pollStatus, songs, t.analyzingOrError, t.loadError],
  );

  const handleUploadFile = useCallback(
    async (
      file: File,
      options?: {
        overrideKey?: string | null;
        category?: SongCategory;
        projectId?: string | null;
      },
    ) => {
      setStatusMessage(null);
      setStatusIsError(false);
      setAnalysisMinimized(false);
      setActiveAnalysis({
        songId: null,
        filename: file.name,
        message: t.uploadingFile(file.name),
        progressPct: 5,
        stage: "uploading",
        isError: false,
        startedAt: Date.now(),
      });
      try {
        const job = await uploadSong(file, {
          profile: settings?.analysis_profile,
          overrideKey: options?.overrideKey || undefined,
          category: options?.category,
          projectId: options?.projectId,
        });
        await refreshSongs();
        setSelectedSongId(job.song_id);
        if (job.status === "ready") {
          setActiveAnalysis(null);
          await loadSong(job.song_id);
        } else {
          setAnalysis(null);
          setActiveAnalysis((prev) => ({
            songId: job.song_id,
            filename: job.filename,
            message: job.progress || job.status,
            progressPct: typeof job.progress_pct === "number" ? job.progress_pct : 5,
            stage: job.stage ?? "queued",
            isError: false,
            startedAt: prev?.startedAt ?? Date.now(),
          }));
          pollStatus(job.song_id, loadSong);
        }
      } catch (err) {
        setActiveAnalysis((prev) => ({
          songId: prev?.songId ?? null,
          filename: prev?.filename ?? file.name,
          message: err instanceof Error ? t.uploadError(err.message) : t.uploadError(""),
          progressPct: null,
          stage: "error",
          isError: true,
          startedAt: prev?.startedAt ?? Date.now(),
        }));
      }
    },
    [loadSong, pollStatus, refreshSongs, settings?.analysis_profile, t],
  );

  const handleUpdateSongMeta = useCallback(
    async (songId: string, payload: UpdateSongMetaRequest) => {
      try {
        await updateSongMeta(songId, payload);
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : t.saveKeyError);
        setStatusIsError(true);
      }
    },
    [refreshSongs, t.saveKeyError],
  );

  const handleCreateProject = useCallback(
    async (payload: CreateProjectRequest) => {
      try {
        await createProject(payload);
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : t.saveKeyError);
        setStatusIsError(true);
      }
    },
    [refreshSongs, t.saveKeyError],
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      try {
        await deleteProject(projectId);
        if (soloProjectId === projectId) setSoloProjectId(null);
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : t.deleteError);
        setStatusIsError(true);
      }
    },
    [refreshSongs, soloProjectId, t.deleteError],
  );

  const handleDeleteSong = useCallback(
    async (songId: string) => {
      try {
        if (activeAnalysis?.songId === songId) {
          stopPolling();
          setActiveAnalysis(null);
          setAnalysisMinimized(false);
        }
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
          setView((prev) => (prev === "studio" ? "library" : prev));
        }
        await refreshSongs();
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : t.deleteError);
        setStatusIsError(true);
      }
    },
    [activeAnalysis?.songId, refreshSongs, selectedSongId, stopPolling, t.deleteError],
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
      setPlayingTime(target.start);
    },
    [analysis, jumpToTime],
  );

  const handleSelectBar = useCallback(
    (barNumber: number, shiftKey: boolean, jumpTime?: number) => {
      if (shiftKey && startBar !== null) {
        const nextStart = Math.min(startBar, barNumber);
        const nextEnd = Math.max(endBar ?? startBar, barNumber);
        handleSelectRange(nextStart, nextEnd);
        setInspectedBar(barNumber);
      } else {
        setInspectedBar((prev) => (prev === barNumber ? null : barNumber));
        handleSelectRange(barNumber, barNumber);
        if (typeof jumpTime === "number") {
          jumpToTime(jumpTime);
          setPlayingTime(jumpTime);
        }
      }
    },
    [endBar, handleSelectRange, jumpToTime, startBar],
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
    let tNow = audio.currentTime;

    if (loopActive && selectionBounds && tNow >= selectionBounds.end - 0.04) {
      audio.currentTime = selectionBounds.start;
      tNow = selectionBounds.start;
      if (audio.paused) {
        void audio.play().catch(() => {});
      }
    }

    setPlayingTime(tNow);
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

      let startedStreaming = false;
      try {
        await streamChatMessage(
          selectedSongId,
          {
            question,
            start_bar: startBar,
            end_bar: endBar,
            history: priorHistory,
          },
          (chunk) => {
            if (!startedStreaming) {
              startedStreaming = true;
              setChatMessages((prev) => [...prev, { role: "model", content: chunk }]);
            } else {
              setChatMessages((prev) =>
                prev.map((msg, idx) =>
                  idx === prev.length - 1
                    ? { ...msg, content: msg.content + chunk }
                    : msg,
                ),
              );
            }
          },
        );
      } catch (err) {
        const detail = err instanceof ApiError ? err.detail : t.chatNetworkError;
        setChatMessages((prev) => [...prev, { role: "error", content: detail }]);
      } finally {
        setChatSending(false);
      }
    },
    [chatMessages, endBar, selectedSongId, startBar, t.chatNetworkError],
  );

  const handleSendSoloChat = useCallback(
    async (question: string) => {
      if (!question.trim()) return;
      const priorHistory: ChatMessage[] = soloChatMessages
        .filter((m): m is ChatMessage => m.role === "user" || m.role === "model")
        .map((m) => ({ role: m.role, content: m.content }));

      setSoloChatMessages((prev) => [...prev, { role: "user", content: question }]);
      setSoloChatSending(true);

      let startedStreaming = false;
      try {
        await streamGeneralChatMessage(
          {
            question,
            history: priorHistory,
            project_id: soloProjectId,
            include_own_songs: soloIncludeOwnSongs,
          },
          (chunk) => {
            if (!startedStreaming) {
              startedStreaming = true;
              setSoloChatMessages((prev) => [...prev, { role: "model", content: chunk }]);
            } else {
              setSoloChatMessages((prev) =>
                prev.map((msg, idx) =>
                  idx === prev.length - 1
                    ? { ...msg, content: msg.content + chunk }
                    : msg,
                ),
              );
            }
          },
        );
      } catch (err) {
        const detail = err instanceof ApiError ? err.detail : t.chatNetworkError;
        setSoloChatMessages((prev) => [...prev, { role: "error", content: detail }]);
      } finally {
        setSoloChatSending(false);
      }
    },
    [soloChatMessages, soloIncludeOwnSongs, soloProjectId, t.chatNetworkError],
  );

  useEffect(() => {
    if (!mobileTutorOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileTutorOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileTutorOpen]);

  useEffect(() => {
    if (view !== "studio") {
      setMobileTutorOpen(false);
    }
  }, [view]);

  const handleAskAboutBar = useCallback(
    (bar: BarAnalysis) => {
      const chord = bar.user_chord ?? bar.selected_chord;
      setStartBar(bar.bar);
      setEndBar(bar.bar);
      setMobileTutorOpen(true);
      const q =
        locale === "en"
          ? `Explain bar #${bar.bar} (${chord}) in context: what is its harmonic function and how do the detected notes relate to it?`
          : `Explícame el compás #${bar.bar} (${chord}) en contexto: ¿cuál es su función armónica y cómo encajan las notas detectadas?`;
      void handleSendChat(q);
    },
    [handleSendChat, locale],
  );

  return (
    <div className="app-shell">
      <TopBar
        activeView={view}
        hasActiveSong={Boolean(analysis)}
        songsCount={songs.length}
        health={health}
        healthError={healthError}
        connection={connection}
        onNavigate={setView}
        onOpenSettings={() => setSettingsOpen(true)}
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

      <AnalysisModal
        analysis={activeAnalysis}
        minimized={analysisMinimized}
        profile={settings?.analysis_profile}
        onMinimize={() => setAnalysisMinimized(true)}
        onCloseError={() => {
          setActiveAnalysis(null);
          setAnalysisMinimized(false);
        }}
      />

      {activeAnalysis && analysisMinimized ? (
        <StatusBanner
          message={`${activeAnalysis.filename}: ${activeAnalysis.message}`}
          isError={activeAnalysis.isError}
          progressPct={activeAnalysis.progressPct}
          canExpand={!activeAnalysis.isError}
          onExpand={() => setAnalysisMinimized(false)}
          onDismiss={
            activeAnalysis.isError
              ? () => {
                  setActiveAnalysis(null);
                  setAnalysisMinimized(false);
                }
              : undefined
          }
        />
      ) : (
        <StatusBanner
          message={statusMessage}
          isError={statusIsError}
          onDismiss={
            statusIsError
              ? () => {
                  setStatusMessage(null);
                  setStatusIsError(false);
                }
              : undefined
          }
        />
      )}

      {view === "menu" && (
        <main className="view-container">
          <EntryMenu
            songs={songs}
            onNavigate={setView}
            onOpenSong={(id) => void loadSong(id)}
          />
        </main>
      )}

      {view === "upload" && (
        <main className="view-container">
          <UploadView
            analysisProfile={settings?.analysis_profile}
            songsCount={songs.length}
            projects={projects}
            onUploadFile={(file, opts) => void handleUploadFile(file, opts)}
            onGoToLibrary={() => setView("library")}
          />
        </main>
      )}

      {view === "library" && (
        <main className="view-container">
          <LibraryView
            songs={songs}
            projects={projects}
            selectedSongId={selectedSongId}
            onOpenSong={(id) => void loadSong(id)}
            onDeleteSong={(id) => void handleDeleteSong(id)}
            onUpdateSongMeta={handleUpdateSongMeta}
            onCreateProject={handleCreateProject}
            onDeleteProject={handleDeleteProject}
            onGoToUpload={() => setView("upload")}
          />
        </main>
      )}

      {view === "tutor" && (
        <main className="view-container">
          <SoloTutorView
            messages={soloChatMessages}
            sending={soloChatSending}
            projects={projects}
            selectedProjectId={soloProjectId}
            includeOwnSongs={soloIncludeOwnSongs}
            ownSongsReadyCount={
              songs.filter(
                (s) =>
                  s.category === "own" &&
                  s.status === "ready" &&
                  (!soloProjectId || s.project_id === soloProjectId),
              ).length
            }
            onSelectProject={setSoloProjectId}
            onToggleIncludeOwnSongs={setSoloIncludeOwnSongs}
            onSend={handleSendSoloChat}
            onReset={() => {
              setSoloChatMessages([]);
              void clearGeneralChatHistory(soloProjectId).catch(() => {});
            }}
          />
        </main>
      )}

      {view === "studio" && analysis && (
        <main className="workspace">
          <div className="studio-column">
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
              playingTime={playingTime}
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
              songId={analysis.song_id}
              audioUrl={getSongAudioUrl(analysis.song_id)}
              availableStems={availableStems}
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
          </div>

          {mobileTutorOpen && (
            <div
              className="tutor-mobile-backdrop"
              aria-hidden="true"
              onClick={() => setMobileTutorOpen(false)}
            />
          )}

          <TutorChat
            analysis={analysis}
            startBar={startBar}
            endBar={endBar}
            messages={chatMessages}
            sending={chatSending}
            mobileOpen={mobileTutorOpen}
            onCloseMobile={() => setMobileTutorOpen(false)}
            onSend={handleSendChat}
            onReset={() => {
              setChatMessages([]);
              if (selectedSongId) {
                void clearSongChatHistory(selectedSongId).catch(() => {});
              }
            }}
          />

          {!mobileTutorOpen && (
            <button
              type="button"
              className={`tutor-fab${chatSending ? " sending" : ""}`}
              aria-label={t.openTutor}
              title={t.openTutor}
              onClick={() => setMobileTutorOpen(true)}
            >
              <MessageSquareText size={20} aria-hidden="true" />
              <span className="tutor-fab-label">{t.navTutor}</span>
              {chatMessages.length > 0 && (
                <span className="tutor-fab-badge tabular">{chatMessages.length}</span>
              )}
            </button>
          )}
        </main>
      )}
    </div>
  );
}

export default App;
