"""Django settings. Everything environment-specific comes from backend/.env (see .env.example)."""

from datetime import timedelta
from pathlib import Path

import environ
from foundation import settings as foundation

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(DEBUG=(bool, False))
# read_env also exports values into os.environ, which is how the Hatchet SDK finds
# HATCHET_CLIENT_TOKEN / HATCHET_CLIENT_TLS_STRATEGY.
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env("DEBUG")
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])

INSTALLED_APPS = [
    # daphne must come first so `runserver` serves ASGI (HTTP + websockets).
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "corsheaders",
    "rest_framework",
    # Remembers every refresh token handed out, so one can be revoked (spec 0017).
    "rest_framework_simplejwt.token_blacklist",
    "channels",
    # Shared plumbing from django-foundation (spec 0015), the same package rent-tracker and Eden
    # Tracker use, so a security fix made there reaches every project:
    #   foundation.jobs      the Hatchet client, task discovery, `manage.py hatchet_worker`
    #   foundation.security  ALTCHA captcha on sign-in, rate limits, security headers
    #   foundation.mfa       two-factor sign-in on allauth.mfa (needs the three allauth apps)
    "django_altcha",
    "foundation.jobs",
    "foundation.security",
    "allauth",
    "allauth.account",
    "allauth.mfa",
    "foundation.mfa",
    # Platform apps: shared plumbing, no product features.
    "apps.core",
    "apps.accounts",
    "apps.realtime",
    "apps.jobs",
    # Domain apps, lowest layer first. A domain app may only import from apps listed above it
    # (enforced by apps/core/test_architecture.py).
    "apps.providers",
    "apps.library",
    "apps.rag",
    "apps.agents",
    "apps.chat",
    "apps.scoring",
    "apps.evals",
    "apps.benchmarks",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    # Content-Security-Policy, Permissions-Policy and X-Frame-Options on every Django response
    # (foundation; since 0.4.0 the list includes Django's XFrameOptionsMiddleware, so it isn't
    # listed again below). `manage.py check` reports it if one goes missing (foundation.E005).
    *foundation.SECURITY_MIDDLEWARE,
    # Serves the built SPA and collected static files in the production image (one container,
    # one origin, no nginx). Below the security headers so its files get them too; a no-op in
    # dev, where Vite serves the frontend.
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    # allauth refuses to start without it; it only matters to the Django admin's login.
    *foundation.MFA_MIDDLEWARE,
    "django.contrib.messages.middleware.MessageMiddleware",
]

ROOT_URLCONF = "config.urls"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

DATABASES = {"default": env.db("DATABASE_URL")}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
# collectstatic writes the admin's and DRF's files here when the Docker image is built.
STATIC_ROOT = BASE_DIR / "staticfiles"

# The built frontend, present only in the production image (Dockerfile copies frontend/dist
# here). WhiteNoise serves its files from the site root; config/urls.py sends every other
# non-API path to its index.html so client-side routes survive a reload.
SPA_ROOT = BASE_DIR / "spa"
SPA_INDEX = SPA_ROOT / "index.html"
if SPA_INDEX.exists():
    WHITENOISE_ROOT = SPA_ROOT

# Uploaded documents. Local disk for now; swapping in S3/GCS later is a STORAGES change only.
# Files are never served directly: the API decides who may read what.
MEDIA_ROOT = env("MEDIA_ROOT", default=str(BASE_DIR / "media"))
FILE_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024  # bigger uploads stream to a temp file
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- API -------------------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    # Rate limits (foundation): per IP on public routes, per account once signed in, and the
    # strict "auth" scope on sign-in. Rates come from THROTTLE_* in .env.
    **foundation.rest_framework(env, debug=DEBUG),
}

# The Vite dev server proxies /api and /ws, so CORS only matters if you hit Django directly.
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=["http://localhost:5173"])
# Origins allowed to POST forms with a session cookie: only the Django admin's login does.
# Deployed, the generated Compose file lists the LAN and public addresses.
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=[])

# --- Realtime --------------------------------------------------------------
# Redis is used ONLY as the Channels layer: the pipe that lets Hatchet workers (another
# process) push events to whichever Daphne process holds the user's websocket.
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {
            "hosts": [
                {
                    "address": env("REDIS_URL", default="redis://localhost:6379/0"),
                    # redis-py 8 defaults socket_timeout to 5s, the same as channels-redis'
                    # blocking BZPOPMIN wait, so idle sockets randomly died with TimeoutError.
                    "socket_timeout": 15,
                }
            ]
        },
    }
}

# --- Sign-in protection (spec 0015) -------------------------------------------
# The cache (a Postgres table, so Redis stays only the Channels layer: it holds rate-limit
# counters and spent captcha challenges), the ALTCHA captcha and the security headers. The
# captcha's HMAC key is derived from SECRET_KEY unless ALTCHA_HMAC_KEY is set.
# Everything the SPA loads is same-origin (Vite proxies /api and /ws), so the default policy fits.
# `debug=DEBUG` (foundation 0.4.0): secure by default. With DEBUG off, the session and CSRF
# cookies are https-only and browsers get HSTS; with DEBUG on (the local dev setup, plain http
# on :8000 / :5173) they aren't, or the browser would drop the cookies and sign-in would break.
# HTTPS=true/false in .env overrides it either way.
globals().update(foundation.security(env, debug=DEBUG, secret_key=SECRET_KEY))
# Sign-in tokens (spec 0017): SIMPLE_JWT and the refresh token's cookie. The access token lasts 15
# minutes and lives in the page's memory; the refresh token lasts 7 days, renewed on every use,
# in an HttpOnly, SameSite=Strict cookie only /api/auth/token/ receives. The cookie is Secure
# whenever HTTPS is on, so plain http works in development and on a LAN-only install.
globals().update(foundation.tokens(env, debug=DEBUG, refresh=timedelta(days=7)))
# Two-factor sign-in: an authenticator app, security keys / passkeys and recovery codes.
# MFA_ENCRYPTION_KEY (a Fernet key) encrypts their secrets at rest. "RAG Lab" is the name
# people see in their authenticator app.
globals().update(foundation.mfa(env, issuer="RAG Lab"))

# The worker's name in Hatchet's dashboard (`manage.py hatchet_worker`, from foundation.jobs).
HATCHET_WORKER_NAME = "rag-worker"

# --- Secrets at rest ---------------------------------------------------------
# Fernet key used by apps.providers.crypto to encrypt LLM API keys in the database.
FIELD_ENCRYPTION_KEY = env("FIELD_ENCRYPTION_KEY")

# Seconds a new websocket has to send its {"type": "auth"} message before we close it.
WS_AUTH_TIMEOUT = 10
