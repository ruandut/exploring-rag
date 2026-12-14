"""The production image's SPA fallback (config/urls.py SPA_ROUTE)."""

import re

import pytest

from config.urls import SPA_ROUTE


@pytest.mark.parametrize("path", ["", "chat", "chat/12", "library/folders/3", "settings"])
def test_client_routes_load_the_spa(path):
    assert re.match(SPA_ROUTE, path)


@pytest.mark.parametrize("path", ["api", "api/health/", "admin/", "static/x.css", "ws/events/"])
def test_server_routes_are_left_alone(path):
    assert not re.match(SPA_ROUTE, path)
