# Music AI Tutor (MVP)

Tutor local de armonía musical con IA: subes una canción, se analiza automáticamente por compás (separación de pistas, tempo/estructura, acordes, notas y tonalidad) y puedes escuchar fragmentos en bucle, corregir acordes o tonalidad y preguntarle sobre su armonía a un tutor basado en Gemini.

---

## Arquitectura del pipeline

1. **Separación de pistas (`demucs-infer` / `htdemucs`):** separa el audio en `bass`, `drums`, `other`, `vocals` y genera una mezcla armónica `harmonic` (`bass + other`).
2. **Tempo, pulsos, compases y secciones (`all-in-one-infer`):** reutiliza los stems ya separados por Demucs (sin duplicar el trabajo) y calcula BPM por compás, `beats`, `downbeats` y secciones (`intro`, `verse`, `chorus`, etc.).
3. **Armonía, notas y tonalidad:**
   - **Acordes:** detector CQT + Viterbi HMM por medio compás con unión de consecutivos iguales, filtro de evidencia de extensiones y resolución de `sus2`/`sus4` según el bajo. Incluye backend opcional/fallback con **Chordino** vía `sonic-annotator`.
   - **Notas:** transcripción polifónica con **Basic Pitch** (`onnxruntime`, sin TensorFlow) sobre los stems `bass` y `other`.
   - **Tonalidad:** estimación global con **`librosa`** (perfiles Krumhansl-Schmuckler) + desempate de relativas mayor/menor usando inicios/finales de sección, frases y duraciones. Soporta fijar la tonalidad a mano.
4. **Fusión por compás:** genera un JSON estructurado con bajo, notas detectadas (ortografía según tonalidad, p. ej. `D#` en Mi menor), sub-acordes, candidatos, confianza calibrada y bandera `uncertain`.
5. **Tutor musical (`google-genai` / `gemini-3.8-flash`):** recibe el JSON del fragmento seleccionado (respetando correcciones manuales) para explicar la función armónica en lenguaje sencillo, proponer cómo aplicar el recurso en una progresión nueva, avisar cuando la detección es dudosa y nunca inventar notas ausentes en los datos.

---

## Requisitos del sistema

- **OS:** Linux x86_64 (probado en Arch Linux, CPU-only; compatible con macOS/Linux con Python 3.11)
- **Python:** **3.11** (recomendado gestionar con [`uv`](https://docs.astral.sh/uv/))
- **Herramientas de sistema:** `ffmpeg` y `libsndfile`
- **Opcional (solo si quieres usar `--chord-backend chordino`):** `sonic-annotator` + plugin Vamp `nnls-chroma`
- **API Key de Gemini:** clave de Google AI Studio en la variable de entorno `GEMINI_API_KEY`

---

## Instalación

```bash
# 1. Clonar el repositorio
git clone https://github.com/nbazaes/music-ai-tutor.git
cd music-ai-tutor

# 2. Crear entorno Python 3.11 e instalar dependencias (PyTorch CPU + ONNX Runtime, sin TensorFlow)
uv sync --python 3.11 --extra dev
```

> **Nota de compatibilidad:** `pyproject.toml` fija `numpy<2.0`, usa `pytorch-cpu` para `torch`/`torchaudio`, excluye `tensorflow` (Basic Pitch corre sobre `onnxruntime`) y actualiza `resampy>=0.4.3` para evitar el uso deprecado de `pkg_resources`.

---

## Configuración de Gemini

```bash
export GEMINI_API_KEY="tu_clave_de_google_ai_studio"

# Variables opcionales:
# export GEMINI_MODEL="gemini-3.8-flash"      # por defecto
# export GEMINI_THINKING_LEVEL="LOW"          # LOW | MEDIUM | HIGH
```

---

## Uso

### 1. Backend API REST desacoplado (FastAPI)

El backend **no sirve HTML ni archivos estáticos**: expone únicamente una API REST versionada bajo `/api/v1` con esquema OpenAPI 3 (`/docs` y `/openapi.json`), CORS configurable y streaming de audio con soporte HTTP `Range`, lista para alimentar tanto al frontend web en React como a una futura app nativa Android.

```bash
export GEMINI_API_KEY="tu_clave_aqui"
.venv/bin/music-tutor serve

# Para exponer en la red local (p. ej. emulador o dispositivo Android):
# .venv/bin/music-tutor serve --host 0.0.0.0 --port 8000 --cors-origins "*"
```

Endpoints principales (`/api/v1`):
- `GET /` — Metadatos de descubrimiento de la API
- `GET /api/v1/health` — Estado del backend y configuración de Gemini
- `GET /api/v1/songs` — Listado de canciones guardadas (`SongSummary[]`)
- `POST /api/v1/songs` — Subida de audio y encolado de análisis (`202 Accepted`, `JobStatus`)
- `GET /api/v1/songs/{song_id}/status` — Estado del análisis en segundo plano (`JobStatus`)
- `GET /api/v1/songs/{song_id}` — Análisis armónico completo por compás (`SongAnalysis`)
- `DELETE /api/v1/songs/{song_id}` — Eliminar canción y su análisis (`204 No Content`)
- `GET /api/v1/songs/{song_id}/audio` — Streaming de audio con soporte HTTP `Range`
- `PATCH /api/v1/songs/{song_id}/bars/{bar_number}` — Corregir acorde manual de un compás
- `PATCH /api/v1/songs/{song_id}/key` — Sobrescribir tonalidad (re-escribe ortografía enarmónica)
- `POST /api/v1/songs/{song_id}/chat` — Chat con el tutor armónico Gemini (`TutorResponse`)

Documentación interactiva (Swagger UI): **http://127.0.0.1:8000/docs**

### 2. Frontend web desacoplado (React + TypeScript + Vite)

```bash
cd frontend
cp .env.example .env   # opcional: ajusta VITE_API_BASE_URL si el backend corre en otro host/puerto
npm install
npm run dev
```

Abre **http://localhost:5173** en tu navegador:
- Se comunica exclusivamente con la API REST del backend (`VITE_API_BASE_URL`, por defecto `http://127.0.0.1:8000`).
- Sube un archivo de audio (`.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`).
- Explora los acordes por compás agrupados por sección (los compases dudosos se marcan con `[?]`).
- Haz clic en un compás (y `Shift+clic` en otro) o elige una sección para seleccionar un fragmento y reproducirlo en **bucle**.
- Edita cualquier acorde con `✎`, cambia la tonalidad en 1 clic o elimina canciones guardadas.
- Pregunta al tutor en el panel lateral sobre el fragmento seleccionado.

### 3. Línea de comandos (CLI)

```bash
# Analizar una canción (pasos 1 a 4) y guardar JSON por compás
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json

# Fijar tonalidad manualmente
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json --key "C# minor"

# Usar fallback/backend Chordino (requiere sonic-annotator instalado)
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 --chord-backend auto

# Forzar recálculo sin usar caché local
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json --no-cache

# Pregunta puntual al tutor sobre un rango de compases
.venv/bin/music-tutor ask salida.json "Explícame la función de cada acorde" --bars 1-8

# Chat interactivo en terminal
.venv/bin/music-tutor chat salida.json --bars 1-8
```

> **Modo offline para el análisis:** tras la primera ejecución (que descarga los pesos de Demucs y `all-in-one-infer`), puedes ejecutar el análisis sin contactar a Hugging Face usando `HF_HUB_OFFLINE=1 .venv/bin/music-tutor analyze ...`.

### 4. Tests

```bash
.venv/bin/pytest -v
```

Incluye tests con audios WAV sintéticos de progresiones conocidas (`C - G - Am - F`, `Dm7 - G7 - Cmaj7`, inversiones `C/E`, separación por medio compás `Gmaj7 | B`, filtro de extensiones, `sus2`/`sus4` por bajo, ortografía según tonalidad, desempate de relativas, tutor Gemini mockeado y endpoints FastAPI `/api/v1`).

---

## Estructura del proyecto

```text
src/music_tutor/
├── models.py              # Esquemas Pydantic (SongAnalysis, BarAnalysis, SubBarChord, KeyEstimate)
├── theory.py              # Ortografía enarmónica según tonalidad
├── evaluation.py          # Evaluación por raíz, calidad, extensiones y calibración de confianza
├── cache.py               # Caché local por hash SHA-256
├── storage.py             # Persistencia local de canciones, correcciones y tonalidad manual
├── tutor.py               # Servicio del tutor con google-genai (gemini-3.8-flash)
├── server.py              # Backend API REST puro en FastAPI (/api/v1 + CORS + OpenAPI)
├── cli.py                 # CLI: analyze, ask, chat, serve
└── pipeline/
    ├── separation.py      # Paso 1: Demucs (htdemucs)
    ├── structure.py       # Paso 2: all-in-one-infer (tempo, compases, secciones)
    ├── chords.py          # Paso 3a: CQT + Viterbi HMM / Chordino (sonic-annotator)
    ├── notes.py           # Paso 3b: Basic Pitch (ONNX) sobre bass y other
    ├── key.py             # Paso 3c: librosa + desempate de relativas
    ├── fusion.py          # Paso 4: fusión por compás y medio compás
    └── runner.py          # Orquestador con caché

frontend/                  # Cliente web React + TypeScript + Vite (100% desacoplado vía API)
├── .env.example           # Configuración de VITE_API_BASE_URL
├── package.json
├── vite.config.ts
└── src/
    ├── api/
    │   ├── types.ts       # Contratos TypeScript espejados del OpenAPI del backend
    │   └── client.ts      # Cliente HTTP para /api/v1
    ├── constants/
    │   └── music.ts       # Lista de tonalidades y prompts rápidos
    ├── components/
    │   ├── TopBar.tsx
    │   ├── StatusBanner.tsx
    │   ├── SongMetaBar.tsx
    │   ├── AudioPlayerBar.tsx
    │   ├── SectionPills.tsx
    │   ├── BarCard.tsx
    │   ├── BarGrid.tsx
    │   └── TutorChat.tsx
    ├── App.tsx
    ├── main.tsx
    └── index.css

tests/
├── synth.py               # Generador de audios WAV sintéticos
├── test_fusion.py         # Tests de fusión, acordes, tonalidad y Basic Pitch ONNX
├── test_tutor.py          # Tests unitarios del tutor Gemini
└── test_api.py            # Tests de integración FastAPI (/api/v1 + CORS)
```
