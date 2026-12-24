# Production image for the NAS: one image, two roles. `web` runs Daphne (HTTP + websockets) and
# serves the built SPA through WhiteNoise; `worker` runs the Hatchet worker. Compose picks the
# role with `command`. Built by .github/workflows/release.yml, never on the server.

# --- 1. The SPA ----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS frontend
RUN npm install -g pnpm@12.15.0
WORKDIR /build/frontend
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
# The System Design page imports ../docs/specs/*.md at build time.
COPY docs/specs/ /build/docs/specs/
RUN pnpm exec vp build

# --- 2. Django -----------------------------------------------------------------------------
FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_COMPILE_BYTECODE=1 \
    PATH=/opt/venv/bin:$PATH \
    MEDIA_ROOT=/data/media
RUN pip install --no-cache-dir uv
WORKDIR /app/backend
# Dependencies first, so a code-only change reuses this layer.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/ ./
COPY --from=frontend /build/frontend/dist ./spa
# Throwaway values: collectstatic only needs settings to load. None reach the image's
# environment; the Compose file provides the real ones.
RUN DJANGO_SECRET_KEY=build DATABASE_URL=sqlite:// \
    FIELD_ENCRYPTION_KEY=YnVpbGQtb25seS10aHJvd2F3YXkta2V5LW5vLXVzZSE= \
    MFA_ENCRYPTION_KEY=YnVpbGQtb25seS10aHJvd2F3YXkta2V5LW5vLXVzZSE= \
    python manage.py collectstatic --noinput
# Not root. Uploaded documents live in /data/media, a volume both roles mount; it is created here
# so a fresh named volume starts out owned by this user.
RUN useradd --uid 1000 --create-home app && mkdir -p /data/media && chown -R app:app /data
USER app
EXPOSE 8000
CMD ["daphne", "--bind", "0.0.0.0", "--port", "8000", "config.asgi:application"]
