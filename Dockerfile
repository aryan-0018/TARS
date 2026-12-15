# syntax=docker/dockerfile:1

FROM node:22-alpine AS web-builder
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web/ ./
RUN npm run build

FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TARS_DISABLE_RELOAD=1 \
    TARS_ADR_ROOT=/data

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt constraints-linux-py312.txt ./
RUN pip install --upgrade pip && pip install -r requirements.txt -c constraints-linux-py312.txt

COPY run.py tars_cli.py ./
COPY apps/api ./apps/api
COPY .tars ./.tars
COPY --from=web-builder /web/dist ./apps/web/dist

RUN mkdir -p /data && useradd --create-home --shell /bin/sh tars && chown -R tars:tars /app /data
USER tars

EXPOSE 7777
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:7777/api/health >/dev/null || exit 1

CMD ["python", "run.py", "--data", "/data", "--port", "7777", "--container"]
