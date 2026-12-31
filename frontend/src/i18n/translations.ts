export type Locale = "es" | "en";

export interface QuickPromptItem {
  id: string;
  label: string;
  prompt: string;
}

export const TRANSLATIONS = {
  es: {
    appTitle: "Music AI Tutor",
    selectSavedSong: "Seleccionar canción guardada…",
    uploadAudio: "Subir audio",
    settings: "Ajustes",
    settingsTitle: "Ajustes del estudio",
    backendStatus: "Estado del motor",
    backendChecking: "Verificando conexión…",
    backendDisconnected: "Backend desconectado",
    geminiReady: "Tutor listo",
    geminiMissingKey: "Falta GEMINI_API_KEY",
    modelLabel: "Modelo",
    autoFollowLabel: "Seguir reproducción",
    autoFollowDesc: "Desplaza los acordes automáticamente mientras suena el audio",
    languageLabel: "Idioma de la interfaz",
    dangerZone: "Canción actual",
    deleteSong: "Eliminar canción",
    confirmDelete: "¿Eliminar?",
    cancel: "Cancelar",

    emptyTitle: "Tu estudio armónico está listo",
    emptyBody:
      "Sube una pista de audio o elige una canción guardada en la barra superior para analizar sus compases, escuchar bucles y consultar al tutor.",
    emptyCta: "Subir primera canción",
    emptyHint: "Formatos admitidos: MP3, WAV, FLAC, OGG, M4A",

    uploadingFile: (name: string) => `Subiendo ${name}…`,
    uploadError: (msg: string) => `Error al subir: ${msg}`,
    loadError: "No se pudo cargar la canción.",
    analyzingOrError: "Esta canción todavía se está analizando o tuvo un error.",
    deleteError: "Error al eliminar la canción.",
    saveChordError: "No se pudo guardar el acorde.",
    saveKeyError: "No se pudo actualizar la tonalidad.",
    chatNetworkError:
      "No se pudo conectar con la API. Comprueba que el backend FastAPI esté activo.",

    barsCount: (n: number) => `${n} compases`,
    uncertainCount: (n: number) => `${n} dudosos`,
    keyLabel: "Tonalidad",
    tryRelative: (rel: string) => `Probar relativa: ${rel}`,
    bpmVariable: (bpm: number, min: number, max: number) =>
      `${bpm} BPM (${min}–${max})`,
    bpmFixed: (bpm: number) => `${bpm} BPM`,

    chordProgression: "Progresión por compás",
    autoFollowOn: "Siguiendo",
    autoFollowOff: "Manual",
    prevPhrase: "Compases anteriores",
    nextPhrase: "Siguientes compases",
    barCounter: (current: number, total: number) => `Compás ${current} de ${total}`,
    playingNow: "Sonando",
    uncertainBadge: "Dudoso",
    editedBadge: "Editado",
    confidenceLabel: (pct: number) => `${pct}% confianza`,
    clickToInspectHint: "Clic para ver detalle · Shift+clic para seleccionar rango",

    detailTitle: (barNum: number) => `Compás #${barNum}`,
    detailSection: "Sección",
    detailBass: "Bajo",
    detailNotes: "Notas detectadas",
    detailSubChords: "Sub-compases",
    detailCandidates: "Candidatos alternativos",
    detailNoSubChords: "Acorde único en el compás",
    detailNone: "—",
    editChord: "Editar acorde",
    chordPlaceholder: "Ej: Am7, Bbmaj7, G/B",
    save: "Guardar",
    resetChord: "Restaurar detectado",
    askAboutBar: "Preguntar por este compás",
    selectForLoop: "Enfocar bucle",
    closeDetail: "Cerrar detalle",

    play: "Reproducir",
    pause: "Pausar",
    prevBar: "Compás anterior",
    nextBar: "Compás siguiente",
    loopRange: (start: number, end: number) =>
      start === end ? `Bucle #${start}` : `Bucle ${start}–${end}`,
    loopEmpty: "Bucle A–B",
    clearSelection: "Limpiar rango",
    speedLabel: "Velocidad",
    mute: "Silenciar",
    unmute: "Activar sonido",
    selectionSummary: (start: number, end: number) =>
      start === end ? `Compás ${start}` : `Compases ${start}–${end}`,
    noSelectionHint: "Elige una sección o haz clic en un compás",

    tutorTitle: "Tutor de Armonía",
    tutorClear: "Limpiar",
    tutorNoSong: "Sin canción cargada",
    tutorFullSong: (key: string, total: number) =>
      `${key} · Canción completa (${total} compases)`,
    tutorRangeContext: (key: string, start: number, end: number) =>
      start === end
        ? `${key} · Compás ${start}`
        : `${key} · Compases ${start}–${end}`,
    tutorWelcomeTitle: "Pregunta sobre la armonía",
    tutorWelcomeBody:
      "Selecciona una sección o un rango de compases y pregúntame por funciones armónicas, cadencias, escalas o cómo reutilizar esta progresión.",
    tutorThinking: "Analizando la armonía",
    tutorPlaceholder: "Pregunta sobre los acordes seleccionados…",
    tutorSend: "Enviar",
    copyAnswer: "Copiar respuesta",
    copiedAnswer: "Copiado",

    quickPrompts: [
      {
        id: "function",
        label: "Función de acordes",
        prompt:
          "Explícame en lenguaje sencillo la función armónica de cada acorde en este fragmento.",
      },
      {
        id: "apply",
        label: "Aplicar en progresión",
        prompt:
          "¿Qué recurso armónico interesante usa este fragmento y cómo podría aplicarlo en una progresión nueva?",
      },
      {
        id: "uncertain",
        label: "Revisar dudosos y notas",
        prompt:
          "¿Qué compases de este fragmento tienen detección dudosa y qué notas reales se detectaron?",
      },
    ] as QuickPromptItem[],
  },

  en: {
    appTitle: "Music AI Tutor",
    selectSavedSong: "Select a saved song…",
    uploadAudio: "Upload audio",
    settings: "Settings",
    settingsTitle: "Studio settings",
    backendStatus: "Engine status",
    backendChecking: "Checking connection…",
    backendDisconnected: "Backend disconnected",
    geminiReady: "Tutor ready",
    geminiMissingKey: "Missing GEMINI_API_KEY",
    modelLabel: "Model",
    autoFollowLabel: "Auto-follow playback",
    autoFollowDesc: "Automatically scroll chord cards in sync with the audio",
    languageLabel: "Interface language",
    dangerZone: "Current song",
    deleteSong: "Delete song",
    confirmDelete: "Delete?",
    cancel: "Cancel",

    emptyTitle: "Your harmony studio is ready",
    emptyBody:
      "Upload an audio track or choose a saved song from the top bar to explore bar-by-bar chords, loop passages, and ask the AI tutor.",
    emptyCta: "Upload first song",
    emptyHint: "Supported formats: MP3, WAV, FLAC, OGG, M4A",

    uploadingFile: (name: string) => `Uploading ${name}…`,
    uploadError: (msg: string) => `Upload failed: ${msg}`,
    loadError: "Could not load the song.",
    analyzingOrError: "This song is still being analyzed or encountered an error.",
    deleteError: "Could not delete the song.",
    saveChordError: "Could not save chord override.",
    saveKeyError: "Could not update the key.",
    chatNetworkError:
      "Could not reach the API. Make sure the FastAPI backend is running.",

    barsCount: (n: number) => `${n} bars`,
    uncertainCount: (n: number) => `${n} uncertain`,
    keyLabel: "Key",
    tryRelative: (rel: string) => `Try relative: ${rel}`,
    bpmVariable: (bpm: number, min: number, max: number) =>
      `${bpm} BPM (${min}–${max})`,
    bpmFixed: (bpm: number) => `${bpm} BPM`,

    chordProgression: "Bar progression",
    autoFollowOn: "Following",
    autoFollowOff: "Manual",
    prevPhrase: "Previous bars",
    nextPhrase: "Next bars",
    barCounter: (current: number, total: number) => `Bar ${current} of ${total}`,
    playingNow: "Playing",
    uncertainBadge: "Uncertain",
    editedBadge: "Edited",
    confidenceLabel: (pct: number) => `${pct}% confidence`,
    clickToInspectHint: "Click a bar for details · Shift+click to select a range",

    detailTitle: (barNum: number) => `Bar #${barNum}`,
    detailSection: "Section",
    detailBass: "Bass",
    detailNotes: "Detected notes",
    detailSubChords: "Sub-bar chords",
    detailCandidates: "Alternative candidates",
    detailNoSubChords: "Single chord across the bar",
    detailNone: "—",
    editChord: "Edit chord",
    chordPlaceholder: "e.g. Am7, Bbmaj7, G/B",
    save: "Save",
    resetChord: "Reset to detected",
    askAboutBar: "Ask tutor about this bar",
    selectForLoop: "Focus loop",
    closeDetail: "Close details",

    play: "Play",
    pause: "Pause",
    prevBar: "Previous bar",
    nextBar: "Next bar",
    loopRange: (start: number, end: number) =>
      start === end ? `Loop #${start}` : `Loop ${start}–${end}`,
    loopEmpty: "Loop A–B",
    clearSelection: "Clear range",
    speedLabel: "Speed",
    mute: "Mute",
    unmute: "Unmute",
    selectionSummary: (start: number, end: number) =>
      start === end ? `Bar ${start}` : `Bars ${start}–${end}`,
    noSelectionHint: "Pick a section or click a bar",

    tutorTitle: "Harmony Tutor",
    tutorClear: "Clear",
    tutorNoSong: "No song loaded",
    tutorFullSong: (key: string, total: number) =>
      `${key} · Full song (${total} bars)`,
    tutorRangeContext: (key: string, start: number, end: number) =>
      start === end ? `${key} · Bar ${start}` : `${key} · Bars ${start}–${end}`,
    tutorWelcomeTitle: "Ask about the harmony",
    tutorWelcomeBody:
      "Select a section or bar range and ask about harmonic functions, cadences, scales, or how to reuse this progression.",
    tutorThinking: "Analyzing harmony",
    tutorPlaceholder: "Ask about the selected chords…",
    tutorSend: "Send",
    copyAnswer: "Copy answer",
    copiedAnswer: "Copied",

    quickPrompts: [
      {
        id: "function",
        label: "Chord functions",
        prompt:
          "Explain in plain language the harmonic function of each chord in this passage.",
      },
      {
        id: "apply",
        label: "Use in new progression",
        prompt:
          "What interesting harmonic device does this passage use, and how could I apply it in a new progression?",
      },
      {
        id: "uncertain",
        label: "Check uncertain bars",
        prompt:
          "Which bars in this passage have uncertain chord detection and what actual notes were detected?",
      },
    ] as QuickPromptItem[],
  },
} as const;

export type TranslationDict = (typeof TRANSLATIONS)["es"];
