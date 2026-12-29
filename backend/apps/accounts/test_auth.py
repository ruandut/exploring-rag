"""Acceptance tests for docs/specs/0001 (auth) and 0017 (the refresh token's cookie, sign-out).

Rotation, reuse and the CSRF checks are django-foundation's and tested there; these cover how
RAG Lab wires them in.
"""

import json

import pytest
from django.conf import settings
from django.core.management import call_command
from rest_framework.test import APIClient
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

LOGIN = "/api/auth/token/"
REFRESH = "/api/auth/token/refresh/"
LOGOUT = "/api/auth/token/logout/"
CREDENTIALS = {"username": "alice", "password": "s3cret-pass!"}


@pytest.fixture
def browser(user):
    """Signed in, with the cookie jar and the header the app sends."""
    client = APIClient(headers={"X-Requested-With": "XMLHttpRequest"})
    assert client.post(LOGIN, CREDENTIALS).status_code == 200
    return client


def test_at_0017_02_login_returns_only_an_access_token(api, user):
    res = api.post("/api/auth/token/", {"username": "alice", "password": "s3cret-pass!"})
    assert res.status_code == 200
    assert res.json().keys() == {"access"}


def test_at_0001_01_wrong_password_is_rejected(api, user):
    res = api.post("/api/auth/token/", {"username": "alice", "password": "nope"})
    assert res.status_code == 401


def test_at_0001_02_me_requires_a_token(api, db):
    assert api.get("/api/auth/me/").status_code == 401


def test_at_0001_02_me_returns_the_current_user(api, user):
    access = api.post("/api/auth/token/", {"username": "alice", "password": "s3cret-pass!"}).json()[
        "access"
    ]
    api.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    assert api.get("/api/auth/me/").json()["username"] == "alice"


def test_at_0001_03_refresh_issues_a_new_access_token(browser):
    old = browser.cookies["refresh_token"].value
    res = browser.post(REFRESH)
    assert res.status_code == 200
    assert res.json().keys() == {"access"}
    assert browser.cookies["refresh_token"].value != old


def test_at_0017_01_the_refresh_token_is_in_a_cookie_scripts_cant_read(browser):
    cookie = browser.cookies["refresh_token"]
    assert cookie["httponly"] is True
    assert cookie["samesite"] == "Strict"
    assert cookie["path"] == "/api/auth/token/"
    assert cookie["max-age"] == 7 * 24 * 60 * 60
    # Secure follows HTTPS, like the session cookie. CI runs without DEBUG and a local .env with
    # it, so neither value can be assumed here.
    assert settings.REFRESH_COOKIE["secure"] == settings.SESSION_COOKIE_SECURE
    assert bool(cookie["secure"]) == settings.REFRESH_COOKIE["secure"]


def test_at_0017_06_signing_out_ends_the_session(browser):
    copy = browser.cookies["refresh_token"].value
    assert browser.post(LOGOUT).status_code == 204
    assert browser.cookies["refresh_token"].value == ""
    browser.cookies["refresh_token"] = copy
    assert browser.post(REFRESH).status_code == 401


def test_at_0017_11_a_new_password_ends_the_session(
    browser, user, django_capture_on_commit_callbacks
):
    with django_capture_on_commit_callbacks(execute=True):
        user.set_password("another-pass-1")
        user.save()
    assert browser.post(REFRESH).status_code == 401


def test_at_0017_14_both_cookie_routes_need_the_apps_header(browser):
    plain = APIClient()
    plain.cookies = browser.cookies
    assert plain.post(REFRESH).status_code == 403
    assert plain.post(LOGOUT).status_code == 403


def test_at_0017_05_refreshing_doesnt_use_up_sign_in_attempts(browser):
    """Every page load refreshes, so refreshes have a limit of their own (THROTTLE_REFRESH)."""
    assert [browser.post(REFRESH).status_code for _ in range(11)] == [200] * 11
    # The fixture's sign-in was the first of the 10 allowed in a minute.
    answers = [APIClient().post(LOGIN, CREDENTIALS).status_code for _ in range(10)]
    assert answers == [200] * 9 + [429]


def test_create_test_user_mints_a_session_that_can_be_refreshed(db, settings, capsys):
    """The specs sign in with its tokens; a refresh token nobody recorded would be refused."""
    settings.DEBUG = True
    call_command("create_test_user", "spec-user", "pw-12345678")
    refresh = RefreshToken(json.loads(capsys.readouterr().out)["refresh"])
    assert OutstandingToken.objects.filter(jti=refresh["jti"]).exists()
