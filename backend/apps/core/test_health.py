"""The health endpoint is public, so it must not leak why a dependency failed."""

import pytest
from rest_framework.test import APIClient

from apps.core import views


@pytest.mark.django_db
def test_health_hides_failure_details(monkeypatch):
    class BrokenLayer:
        async def send(self, *args, **kwargs):
            raise ConnectionError("redis://secret-host:6379 refused")

    monkeypatch.setattr(views, "get_channel_layer", lambda: BrokenLayer())
    body = APIClient().get("/api/health/").json()
    assert body["redis"] == "error"
    assert "secret-host" not in str(body)
