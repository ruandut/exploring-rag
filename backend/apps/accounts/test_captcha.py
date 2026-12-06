"""The captcha on sign-in, rate limits and security headers (spec 0015), from django-foundation as
wired into RAG Lab.

Challenges come from the real endpoint and are solved here as the browser's widget would, so the
HMAC key, salt and replay store are exercised end to end; only the clock is moved forward past
the minimum solve time.
"""

import base64
import json
import time

import altcha
import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache, caches
from foundation.security import captcha
from rest_framework.test import APIClient
from rest_framework.throttling import SimpleRateThrottle

LOGIN = "/api/auth/token/"
CHALLENGE = "/api/auth/captcha/"
PASSWORD = "s3cret-pass!"


@pytest.fixture(autouse=True)
def _captcha_on(settings):
    settings.ALTCHA_VERIFICATION_ENABLED = True
    # Small challenges keep the suite fast; production difficulty is a setting.
    settings.CAPTCHA_MAX_NUMBER = 1000


@pytest.fixture
def later(monkeypatch):
    """Moves the captcha's clock past the minimum solve time."""
    real = time.time
    monkeypatch.setattr(captcha.time, "time", lambda: real() + captcha.settings.CAPTCHA_MIN_SECONDS)


def solve(client=None) -> str:
    """Fetch a challenge and solve it by brute force, as the browser's widget does."""
    data = (client or APIClient()).get(CHALLENGE).json()
    solution = altcha.solve_challenge(
        data["challenge"], data["salt"], data["algorithm"], data["max_number"]
    )
    payload = {
        "algorithm": data["algorithm"],
        "challenge": data["challenge"],
        "number": solution.number if solution else 0,
        "salt": data["salt"],
        "signature": data["signature"],
    }
    return base64.b64encode(json.dumps(payload).encode()).decode()


def sign_in(payload=None, password=PASSWORD, client=None):
    body = {"username": "alice", "password": password}
    if payload is not None:
        body["altcha"] = payload
    return (client or APIClient()).post(LOGIN, body, format="json")


def _rate(monkeypatch, **overrides):
    # DRF copies the rates onto the class at import, so settings overrides don't reach them.
    monkeypatch.setattr(
        SimpleRateThrottle, "THROTTLE_RATES", {**SimpleRateThrottle.THROTTLE_RATES, **overrides}
    )


# --- the captcha -------------------------------------------------------------------------------


def test_the_challenge_is_public_and_never_cached(db):
    res = APIClient().get(CHALLENGE)
    assert res.status_code == 200
    assert {"algorithm", "challenge", "salt", "signature", "max_number"} <= res.json().keys()
    assert res["Cache-Control"] == "no-store"


def test_at_0015_01_signing_in_needs_a_solved_captcha(user, later):
    res = sign_in()
    assert res.status_code == 400
    assert res.json() == {"altcha": ["Complete the captcha first."]}
    # Checked before the password, so a wrong one says nothing about the password.
    assert sign_in(password="wrong").json() == {"altcha": ["Complete the captcha first."]}

    assert sign_in(solve(), password="wrong").status_code == 401
    res = sign_in(solve())
    assert res.status_code == 200, res.json()
    assert {"access", "refresh"} <= res.json().keys()


def test_at_0015_02_a_captcha_works_once(user, later):
    payload = solve()
    assert sign_in(payload, password="wrong").status_code == 401
    res = sign_in(payload)
    assert res.status_code == 400
    assert res.json() == {"altcha": ["Challenge has already been used."]}


def test_solving_faster_than_a_person_could_is_refused(user):
    assert sign_in(solve()).json() == {"altcha": [captcha.TOO_FAST]}


def test_a_challenge_signed_with_another_key_is_refused(user, later, settings):
    settings.ALTCHA_HMAC_KEY = "someone-elses-key"
    payload = solve()
    settings.ALTCHA_HMAC_KEY = "the-real-key"
    assert sign_in(payload).json() == {"altcha": ["Invalid CAPTCHA token."]}


def test_at_0015_17_the_admin_login_needs_the_captcha(db, client, later):
    boss = get_user_model().objects.create_superuser("boss", password=PASSWORD)
    html = client.get("/admin/login/").content.decode()
    assert "<altcha-widget" in html
    assert 'challengeurl="/api/auth/captcha/"' in html

    login = {"username": "boss", "password": PASSWORD}
    res = client.post("/admin/login/", login)
    assert "Complete the captcha first." in res.content.decode()
    assert "_auth_user_id" not in client.session
    assert client.post("/admin/login/", {**login, "altcha": solve()}).status_code == 302
    assert client.session["_auth_user_id"] == str(boss.pk)


# --- rate limits -------------------------------------------------------------------------------


def test_the_cache_is_a_postgres_table_not_redis(db):
    # Redis stays only the Channels layer: counters and spent challenges live in Postgres.
    assert type(caches["default"]).__name__ == "DatabaseCache"
    cache.set("probe", 1)
    assert cache.get("probe") == 1


def test_at_0015_15_sign_in_is_limited_per_ip(user, settings, monkeypatch):
    settings.ALTCHA_VERIFICATION_ENABLED = False
    _rate(monkeypatch, auth="3/min")
    assert [sign_in(password="wrong").status_code for _ in range(4)] == [401, 401, 401, 429]
    assert sign_in().status_code == 429
    # X-Forwarded-For isn't trusted unless NUM_PROXIES says so.
    assert sign_in(client=APIClient(HTTP_X_FORWARDED_FOR="203.0.113.9")).status_code == 429


def test_signed_in_requests_are_limited_per_account(auth_api, monkeypatch):
    _rate(monkeypatch, user="2/min")
    assert [auth_api.get("/api/auth/me/").status_code for _ in range(3)] == [200, 200, 429]


def test_the_healthcheck_is_never_limited(db, monkeypatch):
    _rate(monkeypatch, anon="2/min")
    assert all(APIClient().get("/api/health/").status_code == 200 for _ in range(5))


# --- AT-0015-16: security headers --------------------------------------------------------------


def test_at_0015_16_security_headers_on_api_and_admin(db, client):
    for path in ("/api/health/", "/admin/login/"):
        res = client.get(path)
        csp = res["Content-Security-Policy"]
        for directive in (
            "default-src 'self'",
            "script-src 'self'",
            "connect-src 'self'",
            "object-src 'none'",
            "frame-ancestors 'none'",
        ):
            assert directive in csp, (path, directive)
        assert res["X-Frame-Options"] == "DENY"
        assert res["X-Content-Type-Options"] == "nosniff"
        assert res["Referrer-Policy"] == "same-origin"
        assert "camera=()" in res["Permissions-Policy"]
