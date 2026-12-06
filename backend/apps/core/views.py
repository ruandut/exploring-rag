import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import connection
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
