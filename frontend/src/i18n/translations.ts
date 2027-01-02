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
    geminiMissingKey: "Falta API key del LLM",
    modelLabel: "Modelo",
    autoFollowLabel: "Seguir reproducción",
    autoFollowDesc: "Desplaza los acordes automáticamente mientras suena el audio",
    languageLabel: "Idioma de la interfaz",
    dangerZone: "Canción actual",
    deleteSong: "Eliminar canción",
    confirmDelete: "¿Eliminar?",
    cancel: "Cancelar",

    processingSection: "Procesamiento de audio",
    processingModeLabel: "Dónde procesar",
    modeLocal: "Local",
    modeLocalDesc: "Usa el backend en este equipo",
    modeRemote: "Remoto",
    modeRemoteDesc: "Homeserver / PC con GPU (ej. GTX 1650)",
    remoteUrlLabel: "URL del servidor remoto",
    remoteUrlPlaceholder: "http://192.168.1.50:8000",
    testConnection: "Probar",
    applyConnection: "Aplicar conexión",
    connectionTesting: "Probando…",
    connectionOk: "Conectado",
    connectionFailed: "No se pudo conectar",
    hardwareDetected: "Hardware detectado",
    deviceModeLabel: "Dispositivo de cómputo",
    deviceAuto: "Automático (GPU si hay)",
    deviceCuda: "GPU (CUDA)",
    deviceCpu: "Solo CPU",

    qualitySection: "Calidad y velocidad del análisis",
    profileFastTitle: "Ligero",
    profileFastDesc: "Menos precisión, mucho más rápido (mdx_q + 1 fold). Ideal para CPU.",
    profileMaxTitle: "Máximo",
    profileMaxDesc: "Más precisión, más lento (htdemucs + ensemble 8 folds). Ideal con GPU.",

    llmSection: "Proveedor de IA (Tutor)",
    llmProviderLabel: "Proveedor",
    llmModelLabel: "Modelo",
    llmCustomModelPlaceholder: "Escribe un modelo personalizado…",
    llmBaseUrlLabel: "URL base (OpenAI compatible)",
    llmBaseUrlPlaceholder: "http://127.0.0.1:11434/v1",
    apiKeyLabel: "API Key (almacenada cifrada en el backend)",
    apiKeyPlaceholder: "Pega tu API key aquí…",
    apiKeyStoredBadge: (hint: string) => `Cifrada en backend (${hint})`,
    apiKeyEnvBadge: (envVar: string, hint: string) => `Desde ${envVar} (${hint})`,
    apiKeyMissingBadge: "Sin configurar",
    apiKeyOptionalHint: "Opcional para servidores locales como Ollama",
    saveApiKey: "Guardar clave",
    clearApiKey: "Borrar clave",
    settingsSaved: "Configuración guardada",
    settingsSaveError: "No se pudo guardar la configuración",
    saveSettings: "Guardar cambios",
    saving: "Guardando…",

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

    navHome: "Inicio",
    navUpload: "Cargar",
    navLibrary: "Biblioteca",
    navTutor: "Tutor IA",
    navStudio: "Estudio",

    menuTitle: "¿Cómo quieres estudiar hoy?",
    menuSubtitle:
      "Elige un modo para empezar: analiza una nueva pista, abre una canción guardada o conversa directamente con el tutor de armonía.",
    menuUploadTitle: "Cargar canción",
    menuUploadDesc:
      "Sube un archivo de audio para detectar acordes por compás, tonalidad, secciones y notas.",
    menuUploadAction: "Subir audio",
    menuLibraryTitle: "Biblioteca",
    menuLibraryDesc:
      "Explora tus canciones ya analizadas y ábrelas al instante con bucles y tutor armónico.",
    menuLibraryCount: (n: number) =>
      n === 1 ? "1 canción guardada" : `${n} canciones guardadas`,
    menuLibraryEmpty: "Aún no hay canciones",
    menuLibraryAction: "Abrir biblioteca",
    menuTutorTitle: "Tutor sin música",
    menuTutorDesc:
      "Habla libremente con la IA sobre teoría, progresiones, escalas, voicings o composición.",
    menuTutorAction: "Abrir chat libre",
    menuRecentTitle: "Recientes en tu biblioteca",

    uploadViewTitle: "Cargar nueva canción",
    uploadViewSubtitle:
      "Arrastra un archivo de audio o selecciónalo desde tu equipo. El análisis se guardará automáticamente en tu biblioteca.",
    uploadDropTitle: "Arrastra tu archivo de audio aquí",
    uploadDropOr: "o haz clic para elegir desde tu equipo",
    uploadKeyOptional: "Tonalidad manual (opcional)",
    uploadKeyAuto: "Detección automática",
    uploadProfileActive: "Perfil activo",
    uploadGoToLibrary: "Ver biblioteca",

    libraryTitle: "Biblioteca de canciones",
    librarySubtitle:
      "Abre cualquier canción analizada en el estudio o limpia pistas que ya no necesites.",
    librarySearchPlaceholder: "Buscar por nombre o tonalidad…",
    libraryEmptyTitle: "Tu biblioteca está vacía",
    libraryEmptyBody:
      "Sube tu primera canción para generar el análisis por compás y empezar a practicar.",
    libraryNoMatches: "No hay canciones que coincidan con tu búsqueda.",
    libraryOpen: "Abrir en estudio",
    libraryStatusReady: "Lista",
    libraryStatusRunning: "Analizando",
    libraryStatusQueued: "En cola",
    libraryStatusError: "Error",

    soloTutorTitle: "Tutor de Armonía (Modo libre)",
    soloTutorContext: "Conversación libre · Sin canción cargada",
    soloTutorWelcomeTitle: "Pregunta lo que quieras sobre música y armonía",
    soloTutorWelcomeBody:
      "Pide explicaciones de teoría, ideas de progresiones para componer, sustituciones de acordes, escalas o ejercicios de oído.",
    soloTutorPlaceholder: "Escribe tu pregunta sobre armonía, acordes o composición…",
    soloQuickPrompts: [
      {
        id: "ii-v-i",
        label: "¿Cómo funciona un II–V–I?",
        prompt:
          "Explícame en lenguaje sencillo cómo funciona una cadencia II–V–I y dame un ejemplo práctico para tocar.",
      },
      {
        id: "nostalgic",
        label: "Progresión nostálgica",
        prompt:
          "Propón una progresión nostálgica de 4 u 8 compases en tonalidad menor usando algún acorde prestado o con séptima.",
      },
      {
        id: "modal-interchange",
        label: "Intercambio modal",
        prompt:
          "¿Qué es el intercambio modal y cuáles son los 3 acordes prestados más útiles para empezar a usarlo?",
      },
      {
        id: "sus-add9",
        label: "Diferencia sus2, sus4 y add9",
        prompt:
          "¿Cuál es la diferencia práctica y sonora entre los acordes sus2, sus4 y add9? Dame ejemplos concretos.",
      },
    ] as QuickPromptItem[],

    categoryAll: "Todas",
    categoryReference: "Referencias",
    categoryOwn: "Canciones propias",
    categoryReferenceSingular: "Referencia",
    categoryOwnSingular: "Canción propia",
    uploadCategoryLabel: "Tipo de pista",
    uploadProjectLabel: "Proyecto de composición (opcional)",
    projectNone: "Sin proyecto",
    projectsTitle: "Proyectos de composición",
    projectAllFilter: "Todos los proyectos",
    projectNewBtn: "Nuevo proyecto",
    projectNamePlaceholder: "Nombre del proyecto (ej. EP Acústico)",
    projectGoalPlaceholder: "Objetivo armónico o estilo (opcional)",
    projectCreate: "Crear proyecto",
    projectDelete: "Eliminar proyecto",
    compositionContextLabel: "Contexto de composición",
    compositionIncludeOwn: "Usar mis canciones propias como referencia",
    compositionOwnCount: (n: number) =>
      n === 1 ? "1 canción propia en memoria" : `${n} canciones propias en memoria`,
    compositionNoOwnYet: "Sube canciones propias para que la IA asesore con tus ideas",

    // Stems mixer, Roman numerals, export, and measure timeline
    stemsToggle: "Mezclador de stems",
    stemsActiveBadge: "Stems activos",
    stemsReset: "Restaurar mezcla",
    stemsLoading: "Cargando stems…",
    stemVocals: "Voz",
    stemBass: "Bajo",
    stemDrums: "Batería",
    stemOther: "Armonía / Otros",
    stemMuteShort: "M",
    stemSoloShort: "S",
    stemMuteTitle: "Silenciar pista",
    stemSoloTitle: "Solo (escuchar solo esta pista)",
    romanLabel: "Grado",
    exportBtn: "Exportar",
    exportMidi: "MIDI (.mid)",
    exportChordPro: "ChordPro (.cho)",
    exportLeadSheet: "Hoja de acordes (.txt)",
    exportJson: "Análisis JSON (.json)",
    measureLabel: (n: number) => `Compás ${n}`,
    listenChord: "Escuchar acorde",
    playProgression: (chords: string) => `Escuchar: ${chords}`,
    stopProgression: "Detener",

    // Analysis progress modal & minimized banner
    analysisModalTitle: "Analizando canción",
    analysisModalErrorTitle: "Error en el análisis",
    analysisElapsed: (time: string) => `Tiempo: ${time}`,
    analysisMinimize: "Minimizar",
    analysisMinimizeToTop: "Minimizar a la barra superior",
    analysisExpand: "Ver detalle",
    analysisClose: "Cerrar",
    analysisBackgroundHint:
      "Puedes minimizar esta ventana y seguir explorando la biblioteca o el tutor mientras termina el análisis.",
    analysisStepPrepare: "Subida y preparación",
    analysisStepPrepareDesc: "Validando audio y preparando el motor",
    analysisStepSeparation: "Separación de pistas",
    analysisStepSeparationDesc: "Aislando voz, bajo, batería y armonía con Demucs",
    analysisStepStructure: "Tempo y estructura",
    analysisStepStructureDesc: "Detectando BPM, compases y secciones musicales",
    analysisStepHarmony: "Acordes, notas y tonalidad",
    analysisStepHarmonyDesc: "Reconocimiento armónico y transcripción polifónica",
    analysisStepFusion: "Fusión final del estudio",
    analysisStepFusionDesc: "Calculando confianza por compás y guardando resultados",

    // Responsive menu, floating tutor & uncertainty details
    openMenu: "Abrir menú",
    closeMenu: "Cerrar menú",
    openTutor: "Abrir tutor IA",
    closeTutor: "Cerrar tutor",
    uncertainTooltip: "Detección dudosa — abre la tarjeta para ver el motivo",
    uncertainDetailTitle: "Detección dudosa",
    uncertainDetailWithCandidates: (pct: number, candidates: string) =>
      `Confianza del ${pct}%. El análisis también consideró ${candidates}. Escucha el compás y selecciona un candidato o edita el acorde si hace falta.`,
    uncertainDetailLowConf: (pct: number) =>
      `Confianza baja (${pct}%) por ambigüedad armónica o notas superpuestas. Escucha el compás y edita el acorde si lo consideras distinto.`,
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
    geminiMissingKey: "Missing LLM API key",
    modelLabel: "Model",
    autoFollowLabel: "Auto-follow playback",
    autoFollowDesc: "Automatically scroll chord cards in sync with the audio",
    languageLabel: "Interface language",
    dangerZone: "Current song",
    deleteSong: "Delete song",
    confirmDelete: "Delete?",
    cancel: "Cancel",

    processingSection: "Audio processing",
    processingModeLabel: "Where to process",
    modeLocal: "Local",
    modeLocalDesc: "Use the backend on this machine",
    modeRemote: "Remote",
    modeRemoteDesc: "Homeserver / GPU machine (e.g. GTX 1650)",
    remoteUrlLabel: "Remote server URL",
    remoteUrlPlaceholder: "http://192.168.1.50:8000",
    testConnection: "Test",
    applyConnection: "Apply connection",
    connectionTesting: "Testing…",
    connectionOk: "Connected",
    connectionFailed: "Connection failed",
    hardwareDetected: "Detected hardware",
    deviceModeLabel: "Compute device",
    deviceAuto: "Auto (GPU if available)",
    deviceCuda: "GPU (CUDA)",
    deviceCpu: "CPU only",

    qualitySection: "Analysis quality & speed",
    profileFastTitle: "Light",
    profileFastDesc: "Lower precision, much faster (mdx_q + 1 fold). Ideal for CPU.",
    profileMaxTitle: "Max",
    profileMaxDesc: "Higher precision, slower (htdemucs + 8-fold ensemble). Best on GPU.",

    llmSection: "AI Provider (Tutor)",
    llmProviderLabel: "Provider",
    llmModelLabel: "Model",
    llmCustomModelPlaceholder: "Enter a custom model name…",
    llmBaseUrlLabel: "Base URL (OpenAI compatible)",
    llmBaseUrlPlaceholder: "http://127.0.0.1:11434/v1",
    apiKeyLabel: "API Key (encrypted at rest on backend)",
    apiKeyPlaceholder: "Paste your API key here…",
    apiKeyStoredBadge: (hint: string) => `Encrypted on backend (${hint})`,
    apiKeyEnvBadge: (envVar: string, hint: string) => `From ${envVar} (${hint})`,
    apiKeyMissingBadge: "Not configured",
    apiKeyOptionalHint: "Optional for local servers like Ollama",
    saveApiKey: "Save key",
    clearApiKey: "Remove key",
    settingsSaved: "Settings saved",
    settingsSaveError: "Could not save settings",
    saveSettings: "Save changes",
    saving: "Saving…",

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

    navHome: "Home",
    navUpload: "Upload",
    navLibrary: "Library",
    navTutor: "AI Tutor",
    navStudio: "Studio",

    menuTitle: "How would you like to study today?",
    menuSubtitle:
      "Pick a mode to start: analyze a new track, open a saved song from your library, or chat directly with the harmony tutor.",
    menuUploadTitle: "Upload song",
    menuUploadDesc:
      "Drop in an audio file to detect bar-by-bar chords, key, sections, and polyphonic notes.",
    menuUploadAction: "Upload audio",
    menuLibraryTitle: "Library",
    menuLibraryDesc:
      "Browse your analyzed songs and jump straight back into looping and harmonic study.",
    menuLibraryCount: (n: number) =>
      n === 1 ? "1 saved song" : `${n} saved songs`,
    menuLibraryEmpty: "No saved songs yet",
    menuLibraryAction: "Open library",
    menuTutorTitle: "Solo AI Tutor",
    menuTutorDesc:
      "Chat freely with the AI about music theory, progressions, scales, voicings, or songwriting.",
    menuTutorAction: "Start free chat",
    menuRecentTitle: "Recent in your library",

    uploadViewTitle: "Upload a new song",
    uploadViewSubtitle:
      "Drag and drop an audio track or choose a file from your device. The analysis is saved automatically to your library.",
    uploadDropTitle: "Drop your audio file here",
    uploadDropOr: "or click to browse from your device",
    uploadKeyOptional: "Manual key override (optional)",
    uploadKeyAuto: "Automatic detection",
    uploadProfileActive: "Active profile",
    uploadGoToLibrary: "View library",

    libraryTitle: "Song library",
    librarySubtitle:
      "Open any analyzed track in the harmony studio or remove tracks you no longer need.",
    librarySearchPlaceholder: "Search by filename or key…",
    libraryEmptyTitle: "Your library is empty",
    libraryEmptyBody:
      "Upload your first song to generate a bar-by-bar harmonic analysis and start practicing.",
    libraryNoMatches: "No songs match your search.",
    libraryOpen: "Open in studio",
    libraryStatusReady: "Ready",
    libraryStatusRunning: "Analyzing",
    libraryStatusQueued: "Queued",
    libraryStatusError: "Error",

    soloTutorTitle: "Harmony Tutor (Free Mode)",
    soloTutorContext: "Free conversation · No song loaded",
    soloTutorWelcomeTitle: "Ask anything about music theory & harmony",
    soloTutorWelcomeBody:
      "Ask for theory explanations, songwriting progression ideas, chord substitutions, scales, or ear-training tips.",
    soloTutorPlaceholder: "Ask about harmony, chords, scales, or songwriting…",
    soloQuickPrompts: [
      {
        id: "ii-v-i",
        label: "How does a II–V–I work?",
        prompt:
          "Explain in plain language how a II–V–I cadence works and give me a practical progression to play.",
      },
      {
        id: "nostalgic",
        label: "Nostalgic progression",
        prompt:
          "Suggest a nostalgic 4- or 8-bar progression in a minor key using a borrowed chord or seventh chords.",
      },
      {
        id: "modal-interchange",
        label: "Modal interchange",
        prompt:
          "What is modal interchange, and what are the 3 most useful borrowed chords to start using right away?",
      },
      {
        id: "sus-add9",
        label: "sus2 vs sus4 vs add9",
        prompt:
          "What is the practical and sonic difference between sus2, sus4, and add9 chords? Give concrete examples.",
      },
    ] as QuickPromptItem[],

    categoryAll: "All",
    categoryReference: "References",
    categoryOwn: "Own songs",
    categoryReferenceSingular: "Reference",
    categoryOwnSingular: "Own song",
    uploadCategoryLabel: "Track type",
    uploadProjectLabel: "Composition project (optional)",
    projectNone: "No project",
    projectsTitle: "Composition projects",
    projectAllFilter: "All projects",
    projectNewBtn: "New project",
    projectNamePlaceholder: "Project name (e.g. Acoustic EP)",
    projectGoalPlaceholder: "Harmonic goal or style (optional)",
    projectCreate: "Create project",
    projectDelete: "Delete project",
    compositionContextLabel: "Composition context",
    compositionIncludeOwn: "Use my own songs as AI reference",
    compositionOwnCount: (n: number) =>
      n === 1 ? "1 own song in context" : `${n} own songs in context`,
    compositionNoOwnYet: "Upload own songs so the AI can advise using your ideas",

    // Stems mixer, Roman numerals, export, and measure timeline
    stemsToggle: "Stems mixer",
    stemsActiveBadge: "Stems active",
    stemsReset: "Reset mix",
    stemsLoading: "Loading stems…",
    stemVocals: "Vocals",
    stemBass: "Bass",
    stemDrums: "Drums",
    stemOther: "Harmony / Other",
    stemMuteShort: "M",
    stemSoloShort: "S",
    stemMuteTitle: "Mute track",
    stemSoloTitle: "Solo track",
    romanLabel: "Degree",
    exportBtn: "Export",
    exportMidi: "MIDI (.mid)",
    exportChordPro: "ChordPro (.cho)",
    exportLeadSheet: "Lead sheet (.txt)",
    exportJson: "Analysis JSON (.json)",
    measureLabel: (n: number) => `Bar ${n}`,
    listenChord: "Audition chord",
    playProgression: (chords: string) => `Play: ${chords}`,
    stopProgression: "Stop",

    // Analysis progress modal & minimized banner
    analysisModalTitle: "Analyzing song",
    analysisModalErrorTitle: "Analysis failed",
    analysisElapsed: (time: string) => `Elapsed: ${time}`,
    analysisMinimize: "Minimize",
    analysisMinimizeToTop: "Minimize to top bar",
    analysisExpand: "View details",
    analysisClose: "Close",
    analysisBackgroundHint:
      "You can minimize this window and keep browsing the library or chatting with the tutor while analysis finishes.",
    analysisStepPrepare: "Upload & preparation",
    analysisStepPrepareDesc: "Validating audio and preparing the pipeline",
    analysisStepSeparation: "Stem separation",
    analysisStepSeparationDesc: "Isolating vocals, bass, drums, and harmony with Demucs",
    analysisStepStructure: "Tempo & structure",
    analysisStepStructureDesc: "Detecting BPM, downbeats, bars, and song sections",
    analysisStepHarmony: "Chords, notes & key",
    analysisStepHarmonyDesc: "Harmonic recognition and polyphonic note transcription",
    analysisStepFusion: "Final bar-level fusion",
    analysisStepFusionDesc: "Computing bar confidence and preparing the studio",

    // Responsive menu, floating tutor & uncertainty details
    openMenu: "Open menu",
    closeMenu: "Close menu",
    openTutor: "Open AI tutor",
    closeTutor: "Close tutor",
    uncertainTooltip: "Uncertain detection — open card to see why",
    uncertainDetailTitle: "Uncertain detection",
    uncertainDetailWithCandidates: (pct: number, candidates: string) =>
      `${pct}% confidence. The analyzer also considered ${candidates}. Listen to the bar and pick a candidate or edit the chord if needed.`,
    uncertainDetailLowConf: (pct: number) =>
      `Low confidence (${pct}%) due to harmonic ambiguity or overlapping notes. Listen to the bar and edit the chord if it sounds different.`,
  },
} as const;

export type TranslationDict = (typeof TRANSLATIONS)["es"];
