import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APIClient


@pytest.fixture(autouse=True)
def in_memory_channel_layer(settings):
    # Tests don't need Redis: the in-memory layer behaves the same within one process.
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}


@pytest.fixture(autouse=True)
def _fresh_throttles(request):
    """Rate-limit counters and spent captchas live in the cache, a Postgres table (spec 0015):
    don't let one test's sign-ins count against another's. Tests without a database have none."""
    for name in ("transactional_db", "db"):
        if name in request.fixturenames:
            request.getfixturevalue(name)  # set the database up first
            cache.clear()
            return


@pytest.fixture(autouse=True)
def _no_captcha(settings):
    """Tests sign in without solving a captcha; apps/accounts/test_captcha.py turns it back on."""
    settings.ALTCHA_VERIFICATION_ENABLED = False


@pytest.fixture
def user(db):
    return get_user_model().objects.create_user("alice", "alice@example.com", "s3cret-pass!")


@pytest.fixture
def other_user(db):
    return get_user_model().objects.create_user("bob", "bob@example.com", "s3cret-pass!")


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def auth_api(api, user):
    api.force_authenticate(user)
    return api
