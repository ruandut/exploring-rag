import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import connection
from django.http import FileResponse
from django.views.decorators.cache import never_cache
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

logger = logging.getLogger(__name__)


@api_view(["GET"])
@permission_classes([AllowAny])
# Never rate limited (spec 0015): the System Design page and healthchecks poll it.
@throttle_classes([])
def health(request):
    """Liveness of the pieces the API depends on. Used by the System Design page."""
    checks = {}
    try:
        with connection.cursor() as cur:
            cur.execute("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
            row = cur.fetchone()
        checks["postgres"] = "ok"
        checks["pgvector"] = row[0] if row else "missing"
    # Anyone can call this endpoint (AllowAny), so the reason for a failure goes to the server
    # log, never into the response: driver errors can name hosts, users and file paths.
    except Exception:  # noqa: BLE001 - surface any failure as a status string
        logger.exception("Health check: Postgres is unavailable")
        checks["postgres"] = "error"
    try:
        async_to_sync(get_channel_layer().send)("health.check", {"type": "noop"})
        checks["redis"] = "ok"
    except Exception:  # noqa: BLE001
        logger.exception("Health check: Redis (channel layer) is unavailable")
        checks["redis"] = "error"
    return Response(checks)


@never_cache
def spa(request):
    """The SPA's index.html for any client-side route (production image only).

    never_cache: index.html names the current build's hashed bundles, so a browser must not keep
    an old copy after an update. The bundles themselves are cached for good by WhiteNoise.
    """
    return FileResponse(open(settings.SPA_INDEX, "rb"), content_type="text/html")
