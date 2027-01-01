# Music AI Tutor

Tutor de armonía musical con IA: subes una canción, se analiza automáticamente por compás (separación de pistas, tempo/estructura, acordes, notas, grados romanos y tonalidad) y puedes escuchar fragmentos en bucle, mezclar stems, exportar a MIDI/ChordPro, organizar proyectos de composición, corregir acordes o tonalidad y conversar en tiempo real (streaming SSE con historial persistente) con un tutor **multi-LLM** (Gemini, Claude, OpenAI, OpenRouter, DeepSeek u Ollama/OpenAI-compatible).

Soporta despliegue completo en **Docker / Docker Compose** (CPU o **GPU NVIDIA CUDA** con MongoDB + Nginx), ejecución **local (CPU)** con perfil rápido o máximo, y ejecución **remota en un homeserver con GPU NVIDIA (CUDA)** configurable directamente desde la interfaz web.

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

### Para despliegue con Docker (recomendado)
- **Docker Engine** y **Docker Compose v2** (`docker compose`)
- **GPU NVIDIA (opcional, muy recomendada):** drivers NVIDIA funcionando (`nvidia-smi`) + [**NVIDIA Container Toolkit**](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html) para usar `docker-compose.cuda.yml`
- **Proveedor LLM:** API key de cualquiera de los proveedores soportados (o un servidor local como Ollama)

### Para instalación manual (sin Docker)
- **OS:** Linux x86_64 (recomendado para servidor/homeserver) o macOS
- **Python:** **3.11** (gestionado con [`uv`](https://docs.astral.sh/uv/))
- **Node.js:** **20+** (solo para el frontend web)
- **Herramientas de sistema:** `ffmpeg` y `libsndfile`
- **Base de datos (opcional):** MongoDB 7+ si configuras `MONGODB_URI` (si no se define, usa almacenamiento local en disco automáticamente)
- **GPU (opcional, muy recomendada):** NVIDIA con soporte CUDA (probado para GPUs de 4 GB VRAM como **GTX 1650** gracias a la limpieza automática de VRAM entre pasos y la cola de 1 análisis simultáneo)
- **Opcional (solo para `--chord-backend chordino`):** `sonic-annotator` + plugin Vamp `nnls-chroma`
- **Proveedor LLM:** API key de cualquiera de los proveedores soportados (o un servidor local como Ollama)

---

## Instalación con Docker (Recomendada)

El repositorio incluye una configuración completa de **Docker Compose** que levanta todo el stack listo para usar:

- **`nginx`** (`docker/Dockerfile.nginx` + `docker/nginx.conf`): compila el frontend React/Vite y sirve la app web + proxy reverso hacia `/api/` y `/docs` en el mismo origen (soporta streaming SSE sin buffering, HTTP `Range` para audio y subidas de hasta 110 MB).
- **`backend`** (`Dockerfile` para CPU / `Dockerfile.cuda` para GPU NVIDIA CUDA 12.4): API FastAPI + pipeline de análisis con Python 3.11, `ffmpeg` y `libsndfile1`.
- **`mongo`** (`mongo:7`): persistencia de canciones, análisis, proyectos de composición e historial de chat con healthcheck automático.
- **Volúmenes persistentes:**
  - `mongo_data` → `/data/db` (base de datos MongoDB).
  - `music_data` → `/data/cache` (pesos descargados de Demucs/Hugging Face, stems separados, archivos de audio y ajustes cifrados).

### 1. Clonar el repositorio y configurar variables (opcional)

```bash
git clone https://github.com/nbazaes/music-ai-tutor.git
cd music-ai-tutor
```

Si deseas personalizar el puerto o precargar API keys de respaldo mediante variables de entorno, crea un archivo `.env` en la raíz del proyecto (este archivo está ignorado por Git y Docker):

```env
# Puerto expuesto por Nginx (por defecto 8080)
APP_PORT=8080

# API keys opcionales (también puedes guardarlas cifradas desde Ajustes en la web)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.8-flash
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
OPENROUTER_API_KEY=
DEEPSEEK_API_KEY=
```

> **Tip:** no es obligatorio definir API keys en `.env`. Puedes levantar el stack directamente y configurar tu proveedor y API key desde **Ajustes → Proveedor de IA (Tutor)** en la interfaz web (se guardan cifradas en el volumen `music_data`).

### 2. Opción A: Levantar en modo CPU

```bash
docker compose up --build -d
```

### 3. Opción B: Levantar con aceleración GPU NVIDIA (CUDA 12.4)

Si tu equipo o homeserver tiene una GPU NVIDIA (p. ej. **GTX 1650**, RTX 20xx/30xx/40xx):

1. Asegúrate de tener instalados los drivers NVIDIA (`nvidia-smi` debe responder) y el **NVIDIA Container Toolkit**:
   ```bash
   # En Ubuntu / Debian (si aún no lo tienes instalado)
   sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit
   sudo nvidia-ctk runtime configure --runtime=docker
   sudo systemctl restart docker
   ```
2. Levanta el stack combinando el compose base con el override de CUDA (`docker-compose.cuda.yml`):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.cuda.yml up --build -d
   ```

> **Nota sobre la primera compilación y primer análisis:** la imagen `Dockerfile.cuda` descarga las ruedas CUDA 12.4 de PyTorch (`torch==2.6.0`, `torchaudio==2.6.0`). Al analizar la primera canción se descargarán los pesos de Demucs y `all-in-one-infer` en el volumen `music_data`, por lo que los análisis posteriores serán inmediatos y no volverán a descargarlos.

### 4. Verificar y acceder a la aplicación

- **Interfaz web:** `http://localhost:8080` (o `http://<IP_DEL_SERVIDOR>:8080` desde otro dispositivo en tu red local / Tailscale)
- **Documentación API (Swagger UI):** `http://localhost:8080/docs`
- **Comprobar salud, GPU y almacenamiento:**
  ```bash
  curl http://localhost:8080/api/v1/health
  ```
  Deberías ver `"status": "ok"`, `"storage_backend": "mongodb"`, y si usaste el modo CUDA, `"detected_device": "cuda"` junto con `"gpu_name"`.

### 5. Comandos útiles de Docker

```bash
# Ver logs en vivo del backend (o de todos los servicios sin especificar nombre)
docker compose logs -f backend

# Detener los contenedores conservando datos, modelos y base de datos
docker compose down

# Actualizar tras un git pull (modo CPU)
git pull && docker compose up --build -d

# Actualizar tras un git pull (modo GPU NVIDIA)
git pull && docker compose -f docker-compose.yml -f docker-compose.cuda.yml up --build -d

# Detener y eliminar también los volúmenes persistentes (borra canciones, caché y MongoDB)
docker compose down -v
```

---

## Instalación local manual (CPU)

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
- El backend cifra cada clave con **Fernet** (`AES-128-CBC + HMAC-SHA256`) antes de escribirla en `<CACHE_DIR>/settings.json` (permisos `0600`, por defecto `.cache/music_tutor/settings.json` en local o `/data/cache/settings.json` en Docker).
- La clave de cifrado se toma de `MUSIC_TUTOR_SECRET_KEY` (si está definida) o se genera automáticamente en `<CACHE_DIR>/.secret.key` (permisos `0600`).
- Los endpoints `GET/PUT /api/v1/settings` **nunca exponen claves en texto plano**; solo devuelven si está configurada y una pista enmascarada (p. ej. `sk-a…9f2c`).

### Variables de entorno

| Variable | Por defecto | Descripción |
| :--- | :--- | :--- |
| `APP_PORT` | `8080` | Puerto del host expuesto por Nginx en Docker Compose |
| `MONGODB_URI` | *(vacío)* | URI de MongoDB (p. ej. `mongodb://mongo:27017`). Si se omite, usa almacenamiento local en disco |
| `MONGODB_DB` | `music_ai_tutor` | Nombre de la base de datos en MongoDB |
| `CORS_ORIGINS` | `localhost:5173,3000` | Orígenes CORS permitidos separados por coma, o `*` |
| `MUSIC_TUTOR_SECRET_KEY` | *(autogenerada)* | Clave maestra para cifrar las API keys guardadas en `settings.json` |
| `MUSIC_TUTOR_CACHE_DIR` | `.cache/music_tutor` | Directorio de caché para stems, modelos y ajustes (`/data/cache` en Docker) |
| `HF_HUB_OFFLINE` | `0` | Ponlo en `1` para ejecutar análisis offline usando modelos ya descargados |
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`, `CUSTOM_LLM_API_KEY` | *(vacío)* | Claves de respaldo por entorno para cada proveedor LLM |

---

## Uso

### 1. Backend API REST desacoplado (FastAPI)

```bash
.venv/bin/music-tutor serve
```

Endpoints principales (`/api/v1`):
- `GET /` — Metadatos de descubrimiento de la API
- `GET /api/v1/health` — Estado del backend, hardware detectado (`cuda`/`cpu`, `gpu_name`), backend de almacenamiento (`local`/`mongodb`), perfil activo y disponibilidad del LLM
- `GET /api/v1/settings` — Configuración actual (perfil, dispositivo, proveedor/modelo LLM y estado enmascarado de claves)
- `PUT /api/v1/settings` — Actualizar perfil (`fast`/`max`), dispositivo (`auto`/`cuda`/`cpu`), proveedor LLM y guardar/borrar API keys cifradas
- `GET /api/v1/songs` — Listado de canciones guardadas (`SongSummary[]`, filtrable por `category` y `project_id`)
- `POST /api/v1/songs` — Subida de audio y encolado de análisis (`202 Accepted`, admite `chord_backend`, `override_key`, `profile`, `category` y `project_id`)
- `GET /api/v1/songs/{song_id}/status` — Estado y progreso por etapas del análisis en segundo plano (`JobStatus`)
- `GET /api/v1/songs/{song_id}` — Análisis armónico completo por compás con grados romanos (`SongAnalysis`)
- `PATCH /api/v1/songs/{song_id}/meta` — Actualizar categoría (`reference`/`own`) o proyecto asociado de una canción
- `DELETE /api/v1/songs/{song_id}` — Eliminar canción y su análisis (`204 No Content`)
- `GET /api/v1/songs/{song_id}/audio` — Streaming de audio con soporte HTTP `Range`
- `GET /api/v1/songs/{song_id}/stems` y `GET /api/v1/songs/{song_id}/stems/{stem_name}` — Listar y transmitir stems separados (`vocals`, `bass`, `drums`, `other`, `harmonic`)
- `GET /api/v1/songs/{song_id}/export?format=midi|chordpro` — Exportar el análisis a MIDI o ChordPro
- `PATCH /api/v1/songs/{song_id}/bars/{bar_number}` — Corregir acorde manual de un compás
- `PATCH /api/v1/songs/{song_id}/key` — Sobrescribir tonalidad (re-escribe ortografía enarmónica)
- `GET/POST/PATCH/DELETE /api/v1/projects` — CRUD de proyectos de composición
- `POST /api/v1/songs/{song_id}/chat` y `/chat/stream` — Chat con el tutor sobre una canción (respuesta directa o streaming SSE)
- `POST /api/v1/chat` y `/chat/stream` — Chat general o por proyecto de composición (respuesta directa o streaming SSE)
- `GET/DELETE /api/v1/chat/history` y `/api/v1/songs/{song_id}/chat/history` — Consultar o limpiar el historial persistente de chat

Documentación interactiva (Swagger UI): **http://127.0.0.1:8000/docs** (o **http://localhost:8080/docs** en Docker)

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
Dockerfile                 # Imagen del backend FastAPI (Python 3.11 + PyTorch CPU)
Dockerfile.cuda            # Imagen del backend FastAPI con aceleración GPU NVIDIA (CUDA 12.4)
docker-compose.yml         # Stack completo: MongoDB + Backend (CPU) + Nginx (Frontend)
docker-compose.cuda.yml    # Override de Compose para habilitar GPU NVIDIA en el backend
.dockerignore
docker/
├── Dockerfile.nginx       # Build multi-stage del frontend React/Vite + Nginx 1.27
└── nginx.conf             # Reverse proxy (/api/, /docs, SSE sin buffering, uploads 110 MB)

src/music_tutor/
├── models.py              # Esquemas Pydantic (SongAnalysis, BarAnalysis, SubBarChord, KeyEstimate)
├── settings.py            # Configuración persistente, detección de GPU y API keys cifradas (Fernet)
├── theory.py              # Ortografía enarmónica según tonalidad y grados romanos
├── evaluation.py          # Evaluación por raíz, calidad, extensiones y calibración de confianza
├── exporter.py            # Exportación a MIDI y ChordPro
├── cache.py               # Caché local por hash SHA-256
├── storage.py             # Persistencia local en disco (canciones, proyectos, historial de chat)
├── mongo_store.py         # Persistencia en MongoDB (canciones, proyectos, historial de chat)
├── tutor.py               # Tutor multi-LLM con soporte SSE (Gemini, Claude, OpenAI, OpenRouter, DeepSeek, Custom)
├── server.py              # Backend API REST en FastAPI (/api/v1 + /settings + /projects + SSE + cola GPU + CORS)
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
    │   └── client.ts      # Cliente HTTP dinámico (Local / Remoto / Nginx proxy) para /api/v1
    ├── constants/
    │   └── music.ts       # Lista de tonalidades y prompts rápidos
    ├── i18n/              # Internacionalización ES / EN
    ├── components/        # TopBar, SettingsModal, AudioPlayerBar, BarGrid, BarDetailDrawer, TutorChat, etc.
    ├── App.tsx
    ├── main.tsx
    └── index.css

tests/
├── synth.py               # Generador de audios WAV sintéticos
├── test_fusion.py         # Tests de fusión, acordes, tonalidad y Basic Pitch ONNX
├── test_tutor.py          # Tests unitarios del tutor
├── test_settings.py       # Tests de cifrado Fernet, /api/v1/settings, multi-LLM y perfiles
├── test_features.py       # Tests de stems, grados romanos y exportación MIDI/ChordPro
├── test_mongo_and_chat.py # Tests de MongoSongStore, proyectos CRUD, SSE e historial de chat
└── test_api.py            # Tests de integración FastAPI (/api/v1 + CORS)
```
