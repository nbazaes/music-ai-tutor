# Music AI Tutor

Tutor de armonía musical con IA: subes una canción, se analiza automáticamente por compás (separación de pistas, tempo/estructura, acordes, notas y tonalidad) y puedes escuchar fragmentos en bucle, corregir acordes o tonalidad y preguntarle sobre su armonía a un tutor **multi-LLM** (Gemini, Claude, OpenAI, OpenRouter, DeepSeek u Ollama/OpenAI-compatible).

Soporta ejecución **local (CPU)** con perfil rápido o máximo, y ejecución **remota en un homeserver con GPU NVIDIA (CUDA)** configurable directamente desde la interfaz web.

---

## Arquitectura del pipeline

1. **Separación de pistas (`demucs-infer`):** separa el audio en `bass`, `drums`, `other`, `vocals` y genera una mezcla armónica `harmonic` (`bass + other`), guardando stems en `PCM_16`.
   - Perfil **Máximo (`max`)**: `htdemucs` (mayor precisión).
   - Perfil **Ligero (`fast`)**: `mdx_q` con `overlap=0.1` (2x–3x más rápido en CPU).
2. **Tempo, pulsos, compases y secciones (`all-in-one-infer`):** reutiliza los stems ya separados por Demucs y calcula BPM por compás, `beats`, `downbeats` y secciones (`intro`, `verse`, `chorus`, etc.).
   - Perfil **Máximo (`max`)**: `harmonix-all` (ensemble de 8 folds).
   - Perfil **Ligero (`fast`)**: `harmonix-fold0` (1 fold, ~6x–8x más rápido en CPU).
3. **Armonía, notas y tonalidad:**
   - **Acordes:** detector CQT + Viterbi HMM por medio compás con unión de consecutivos iguales, filtro de evidencia de extensiones y resolución de `sus2`/`sus4` según el bajo. Incluye backend opcional/fallback con **Chordino** vía `sonic-annotator`.
   - **Notas:** transcripción polifónica con **Basic Pitch** (`onnxruntime`, sin TensorFlow) sobre los stems `bass` y `other`, reutilizando la sesión ONNX en memoria entre pistas.
   - **Tonalidad:** estimación global con **`librosa`** (perfiles Krumhansl-Schmuckler) reutilizando el cromagrama CQT calculado en el paso de acordes + desempate de relativas mayor/menor usando inicios/finales de sección, frases y duraciones. Soporta fijar la tonalidad a mano.
4. **Fusión por compás:** genera un JSON estructurado con bajo, notas detectadas (ortografía según tonalidad, p. ej. `D#` en Mi menor), sub-acordes, candidatos, confianza calibrada y bandera `uncertain`.
5. **Tutor musical multi-LLM:** recibe el JSON del fragmento seleccionado (respetando correcciones manuales) para explicar la función armónica en lenguaje sencillo, proponer cómo aplicar el recurso en una progresión nueva, avisar cuando la detección es dudosa y nunca inventar notas ausentes en los datos.

---

## Requisitos del sistema

- **OS:** Linux x86_64 (recomendado para servidor/homeserver) o macOS
- **Python:** **3.11** (gestionado con [`uv`](https://docs.astral.sh/uv/))
- **Node.js:** **20+** (solo para el frontend web)
- **Herramientas de sistema:** `ffmpeg` y `libsndfile`
- **GPU (opcional, muy recomendada):** NVIDIA con soporte CUDA (probado para GPUs de 4 GB VRAM como **GTX 1650** gracias a la limpieza automática de VRAM entre pasos y la cola de 1 análisis simultáneo)
- **Opcional (solo para `--chord-backend chordino`):** `sonic-annotator` + plugin Vamp `nnls-chroma`
- **Proveedor LLM:** API key de cualquiera de los proveedores soportados (o un servidor local como Ollama)

---

## Instalación local (CPU)

```bash
# 1. Clonar el repositorio
git clone https://github.com/nbazaes/music-ai-tutor.git
cd music-ai-tutor

# 2. Crear entorno Python 3.11 e instalar dependencias (PyTorch CPU + ONNX Runtime, sin TensorFlow)
uv sync --python 3.11 --extra dev
```

> **Nota de compatibilidad:** `pyproject.toml` fija `numpy<2.0`, usa `pytorch-cpu` por defecto, excluye `tensorflow` (Basic Pitch corre sobre `onnxruntime`) y actualiza `resampy>=0.4.3`.

---

## Instalación del backend en un servidor / homeserver (con GPU NVIDIA o CPU)

Como el backend FastAPI está 100% desacoplado, puedes instalarlo en un **homeserver** (por ejemplo, un servidor Ubuntu/Debian/Arch con una **NVIDIA GTX 1650** o superior) y conectarte desde el navegador de tu portátil o móvil en tu red local o mediante Tailscale.

### 1. Instalar dependencias del sistema

En Ubuntu / Debian:
```bash
sudo apt update
sudo apt install -y git ffmpeg libsndfile1 curl
curl -LsSf https://astral.sh/uv/install.sh | sh
```

En Arch Linux:
```bash
sudo pacman -S --needed git ffmpeg libsndfile uv
```

### 2. Clonar el proyecto e instalar el entorno

```bash
git clone https://github.com/nbazaes/music-ai-tutor.git
cd music-ai-tutor

# Crea el entorno base con Python 3.11
uv sync --python 3.11
```

### 3. Habilitar aceleración GPU (NVIDIA CUDA)

Si tu servidor tiene una GPU NVIDIA (p. ej. **GTX 1650**, RTX 20xx/30xx/40xx) con drivers NVIDIA instalados (`nvidia-smi` debe responder correctamente), sustituye las ruedas CPU de PyTorch por las ruedas CUDA:

```bash
# Para CUDA 12.4 (compatible con drivers NVIDIA modernos y Turing/GTX 1650+)
uv pip install --python .venv/bin/python --reinstall \
  torch==2.6.0 torchaudio==2.6.0 \
  --index-url https://download.pytorch.org/whl/cu124

# Opcional: acelerar también Basic Pitch en GPU
# uv pip install --python .venv/bin/python onnxruntime-gpu
```

Verifica que PyTorch detecta tu GPU:
```bash
.venv/bin/python -c "import torch; print('CUDA:', torch.cuda.is_available(), '| GPU:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"
```

> **Gestión de 4 GB VRAM (GTX 1650):** el pipeline detecta `cuda` automáticamente (`device="auto"`), libera la caché de VRAM (`torch.cuda.empty_cache()`) entre Demucs y `all-in-one-infer`, y el servidor serializa los análisis de uno en uno para evitar errores de `CUDA out of memory` si se suben varias canciones a la vez.

### 4. Arrancar el backend en red local

```bash
# Escucha en todas las interfaces (puerto 8000) y permite peticiones CORS desde tu portátil/móvil
.venv/bin/music-tutor serve --host 0.0.0.0 --port 8000 --cors-origins "*"
```

> Si prefieres restringir CORS a orígenes concretos, usa por ejemplo:
> `--cors-origins "http://localhost:5173,http://192.168.1.20:5173"`

Comprueba que responde desde otro equipo en tu red:
```bash
curl http://<IP_DEL_SERVIDOR>:8000/api/v1/health
```
Deberías ver `"detected_device": "cuda"` y `"gpu_name": "NVIDIA GeForce GTX 1650"` (o tu GPU).

### 5. Dejarlo corriendo como servicio `systemd` (opcional, recomendado)

Crea el archivo `/etc/systemd/system/music-ai-tutor.service` ajustando `<USUARIO>` y la ruta del repositorio:

```ini
[Unit]
Description=Music AI Tutor FastAPI Backend
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=<USUARIO>
WorkingDirectory=/home/<USUARIO>/music-ai-tutor
Environment="CORS_ORIGINS=*"
# Opcional: fija una clave maestra propia para cifrar las API keys guardadas
# Environment="MUSIC_TUTOR_SECRET_KEY=tu_clave_secreta_larga"
ExecStart=/home/<USUARIO>/music-ai-tutor/.venv/bin/music-tutor serve --host 0.0.0.0 --port 8000
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Habilita e inicia el servicio:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now music-ai-tutor
sudo systemctl status music-ai-tutor

# Ver logs en vivo
journalctl -u music-ai-tutor -f
```

### 6. Conectar la interfaz web al servidor remoto

1. Abre la app web en tu PC (`http://localhost:5173`).
2. Haz clic en **Ajustes** (esquina superior derecha).
3. En **Procesamiento de audio**, elige **Remoto** e ingresa `http://<IP_DEL_SERVIDOR>:8000` (o tu URL de Tailscale).
4. Pulsa **Probar** para confirmar la conexión y ver la GPU detectada, y luego **Aplicar conexión**.
5. Elige el perfil **Máximo** (recomendado con GPU) o **Ligero** (recomendado en CPU) y guarda tus cambios.

---

## Proveedores de IA y almacenamiento cifrado de API Keys

Puedes configurar el tutor con cualquiera de estos proveedores desde **Ajustes → Proveedor de IA (Tutor)** en la interfaz web, o mediante variables de entorno en el servidor:

| Proveedor | ID | Variable de entorno (respaldo) | Modelo por defecto |
| :--- | :--- | :--- | :--- |
| **Google Gemini** | `gemini` | `GEMINI_API_KEY` | `gemini-3.8-flash` |
| **Anthropic (Claude)** | `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| **OpenAI** | `openai` | `OPENAI_API_KEY` | `gpt-4o-mini` |
| **OpenRouter** | `openrouter` | `OPENROUTER_API_KEY` | `google/gemini-2.5-flash` |
| **DeepSeek** | `deepseek` | `DEEPSEEK_API_KEY` | `deepseek-chat` |
| **OpenAI Compatible (Ollama / Custom)** | `openai_compatible` | `CUSTOM_LLM_API_KEY` *(opcional)* | `llama3.1:8b` |

### Seguridad de las API Keys
- Al guardar una API key desde la interfaz web, el frontend la envía al backend y **no la guarda en `localStorage`**.
- El backend cifra cada clave con **Fernet** (`AES-128-CBC + HMAC-SHA256`) antes de escribirla en `~/.cache/music_tutor/settings.json` (permisos `0600`).
- La clave de cifrado se toma de `MUSIC_TUTOR_SECRET_KEY` (si está definida) o se genera automáticamente en `~/.cache/music_tutor/.secret.key` (permisos `0600`).
- Los endpoints `GET/PUT /api/v1/settings` **nunca exponen claves en texto plano**; solo devuelven si está configurada y una pista enmascarada (p. ej. `sk-a…9f2c`).

---

## Uso

### 1. Backend API REST desacoplado (FastAPI)

```bash
.venv/bin/music-tutor serve
```

Endpoints principales (`/api/v1`):
- `GET /` — Metadatos de descubrimiento de la API
- `GET /api/v1/health` — Estado del backend, hardware detectado (`cuda`/`cpu`, `gpu_name`), perfil activo y disponibilidad del LLM
- `GET /api/v1/settings` — Configuración actual (perfil, dispositivo, proveedor/modelo LLM y estado enmascarado de claves)
- `PUT /api/v1/settings` — Actualizar perfil (`fast`/`max`), dispositivo (`auto`/`cuda`/`cpu`), proveedor LLM y guardar/borrar API keys cifradas
- `GET /api/v1/songs` — Listado de canciones guardadas (`SongSummary[]`)
- `POST /api/v1/songs` — Subida de audio y encolado de análisis (`202 Accepted`, admite `chord_backend`, `override_key` y `profile`)
- `GET /api/v1/songs/{song_id}/status` — Estado del análisis en segundo plano (`JobStatus`)
- `GET /api/v1/songs/{song_id}` — Análisis armónico completo por compás (`SongAnalysis`)
- `DELETE /api/v1/songs/{song_id}` — Eliminar canción y su análisis (`204 No Content`)
- `GET /api/v1/songs/{song_id}/audio` — Streaming de audio con soporte HTTP `Range`
- `PATCH /api/v1/songs/{song_id}/bars/{bar_number}` — Corregir acorde manual de un compás
- `PATCH /api/v1/songs/{song_id}/key` — Sobrescribir tonalidad (re-escribe ortografía enarmónica)
- `POST /api/v1/songs/{song_id}/chat` — Chat con el tutor armónico configurado (`TutorResponse`)

Documentación interactiva (Swagger UI): **http://127.0.0.1:8000/docs**

### 2. Frontend web desacoplado (React + TypeScript + Vite)

```bash
cd frontend
cp .env.example .env   # opcional: ajusta VITE_API_BASE_URL (por defecto http://127.0.0.1:8000)
npm install
npm run dev
```

Abre **http://localhost:5173** en tu navegador:
- Configura en **Ajustes** si quieres procesar en modo **Local** o **Remoto**, elige perfil **Ligero** o **Máximo**, selecciona tu proveedor de IA y guarda tu API key cifrada.
- Sube un archivo de audio (`.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`, `.aac`, `.opus`).
- Explora los acordes por compás agrupados por sección, selecciona rangos para reproducir en **bucle**, edita acordes o tonalidad y consulta al tutor en el panel lateral.

### 3. Línea de comandos (CLI)

```bash
# Analizar una canción (perfil máximo, autodetectando GPU CUDA si existe)
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json

# Perfil ligero para PCs solo CPU (mdx_q + harmonix-fold0)
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json --profile fast

# Forzar dispositivo específico (auto | cuda | cpu)
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json --device cuda

# Fijar tonalidad manualmente
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json --key "C# minor"

# Usar fallback/backend Chordino (requiere sonic-annotator instalado)
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 --chord-backend auto

# Forzar recálculo sin usar caché local
.venv/bin/music-tutor analyze ruta/a/cancion.mp3 -o salida.json --no-cache

# Pregunta puntual o chat interactivo en terminal
.venv/bin/music-tutor ask salida.json "Explícame la función de cada acorde" --bars 1-8
.venv/bin/music-tutor chat salida.json --bars 1-8
```

> **Modo offline para el análisis:** tras la primera ejecución (que descarga los pesos de Demucs y `all-in-one-infer`), puedes ejecutar el análisis sin contactar a Hugging Face usando `HF_HUB_OFFLINE=1 .venv/bin/music-tutor analyze ...`.

### 4. Tests

```bash
.venv/bin/pytest -v
```

Incluye tests con audios WAV sintéticos, fusión armónica, desempate de relativas, cifrado en reposo de API keys y permisos `0600`, endpoints `/api/v1/settings`, tutor multi-proveedor (Gemini, Claude, OpenRouter, OpenAI) y endpoints FastAPI `/api/v1`.

---

## Estructura del proyecto

```text
src/music_tutor/
├── models.py              # Esquemas Pydantic (SongAnalysis, BarAnalysis, SubBarChord, KeyEstimate)
├── settings.py            # Configuración persistente, detección de GPU y API keys cifradas (Fernet)
├── theory.py              # Ortografía enarmónica según tonalidad
├── evaluation.py          # Evaluación por raíz, calidad, extensiones y calibración de confianza
├── cache.py               # Caché local por hash SHA-256
├── storage.py             # Persistencia local de canciones, correcciones y tonalidad manual
├── tutor.py               # Tutor multi-LLM (Gemini, Anthropic/Claude, OpenAI, OpenRouter, DeepSeek, Custom)
├── server.py              # Backend API REST en FastAPI (/api/v1 + /settings + cola GPU + CORS)
├── cli.py                 # CLI: analyze (--profile, --device), ask, chat, serve
└── pipeline/
    ├── separation.py      # Paso 1: Demucs (htdemucs / mdx_q, salida PCM_16)
    ├── structure.py       # Paso 2: all-in-one-infer (harmonix-all / harmonix-fold0)
    ├── chords.py          # Paso 3a: CQT + Viterbi HMM / Chordino (sonic-annotator)
    ├── notes.py           # Paso 3b: Basic Pitch (ONNX con caché de sesión) sobre bass y other
    ├── key.py             # Paso 3c: librosa (reutilizando CQT chroma) + desempate de relativas
    ├── fusion.py          # Paso 4: fusión por compás y medio compás
    └── runner.py          # Orquestador con perfiles fast/max, autodetección CUDA y limpieza de VRAM

frontend/                  # Cliente web React + TypeScript + Vite (100% desacoplado vía API)
├── .env.example           # Configuración de VITE_API_BASE_URL
├── package.json
├── vite.config.ts
└── src/
    ├── api/
    │   ├── types.ts       # Contratos TypeScript espejados del OpenAPI del backend
    │   └── client.ts      # Cliente HTTP dinámico (Local / Remoto) para /api/v1
    ├── constants/
    │   └── music.ts       # Lista de tonalidades y prompts rápidos
    ├── i18n/              # Internacionalización ES / EN
    ├── components/
    │   ├── TopBar.tsx
    │   ├── SettingsModal.tsx  # Modal de Ajustes (Local/Remoto, Ligero/Máximo, Multi-LLM cifrado)
    │   ├── StatusBanner.tsx
    │   ├── SongMetaBar.tsx
    │   ├── AudioPlayerBar.tsx
    │   ├── SectionPills.tsx
    │   ├── BarCard.tsx
    │   ├── BarGrid.tsx
    │   ├── BarDetailDrawer.tsx
    │   └── TutorChat.tsx
    ├── App.tsx
    ├── main.tsx
    └── index.css

tests/
├── synth.py               # Generador de audios WAV sintéticos
├── test_fusion.py         # Tests de fusión, acordes, tonalidad y Basic Pitch ONNX
├── test_tutor.py          # Tests unitarios del tutor
├── test_settings.py       # Tests de cifrado Fernet, /api/v1/settings, multi-LLM y perfiles
└── test_api.py            # Tests de integración FastAPI (/api/v1 + CORS)
```
