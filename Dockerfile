FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_SYSTEM_PYTHON=1 \
    MUSIC_TUTOR_CACHE_DIR=/data/cache \
    HF_HOME=/data/cache/hf \
    TORCH_HOME=/data/cache/torch

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libsndfile1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /app

COPY pyproject.toml uv.lock README.md ./
COPY src ./src

RUN uv pip install --no-cache .

RUN mkdir -p /data/cache

EXPOSE 8000

CMD ["uvicorn", "music_tutor.server:app", "--host", "0.0.0.0", "--port", "8000"]
