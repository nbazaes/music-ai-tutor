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

### 1. Interfaz web local (FastAPI)

```bash
export GEMINI_API_KEY="tu_clave_aqui"
.venv/bin/music-tutor serve
```

Abre **http://127.0.0.1:8000** en tu navegador:
- Sube un archivo de audio (`.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`).
- Explora los acordes por compás agrupados por sección (los compases dudosos se marcan con `?`).
- Haz clic en un compás (y `Shift+clic` en otro) o elige una sección para seleccionar un fragmento y reproducirlo en **bucle**.
- Edita cualquier acorde con el botón `✎` o cambia la tonalidad en 1 clic (las notas se re-escriben automáticamente).
- Pregunta al tutor en el panel lateral sobre el fragmento seleccionado.

### 2. Línea de comandos (CLI)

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

### 3. Tests

```bash
.venv/bin/pytest -v
```

Incluye tests con audios WAV sintéticos de progresiones conocidas (`C - G - Am - F`, `Dm7 - G7 - Cmaj7`, inversiones `C/E`, separación por medio compás `Gmaj7 | B`, filtro de extensiones, `sus2`/`sus4` por bajo, ortografía según tonalidad, desempate de relativas, tutor Gemini mockeado y endpoints FastAPI).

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
├── server.py              # Backend FastAPI (subida, streaming Range, ediciones y chat)
├── cli.py                 # CLI: analyze, ask, chat, serve
├── pipeline/
│   ├── separation.py      # Paso 1: Demucs (htdemucs)
│   ├── structure.py       # Paso 2: all-in-one-infer (tempo, compases, secciones)
│   ├── chords.py          # Paso 3a: CQT + Viterbi HMM / Chordino (sonic-annotator)
│   ├── notes.py           # Paso 3b: Basic Pitch (ONNX) sobre bass y other
│   ├── key.py             # Paso 3c: librosa + desempate de relativas
│   ├── fusion.py          # Paso 4: fusión por compás y medio compás
│   └── runner.py          # Orquestador con caché
└── static/
    ├── index.html         # Interfaz web local
    ├── styles.css
    └── app.js
tests/
├── synth.py               # Generador de audios WAV sintéticos
├── test_fusion.py         # Tests de fusión, acordes, tonalidad y Basic Pitch ONNX
├── test_tutor.py          # Tests unitarios del tutor Gemini
└── test_api.py            # Tests de integración FastAPI
```
