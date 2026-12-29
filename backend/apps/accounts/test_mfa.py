"""Two-factor sign-in (spec 0015), from django-foundation as wired into RAG Lab. The package's own
tests cover each flow in depth; these prove the spec's scenarios on this app's routes, with its
username sign-in and its admin login.

App codes are computed from the real secret, as a phone would; security keys are a software key
(softkey.py) answering the real challenges.
"""

import time

import pytest
from allauth.mfa.models import Authenticator
from allauth.mfa.totp.internal.auth import format_hotp_value, hotp_value
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from rest_framework.throttling import SimpleRateThrottle

from apps.accounts.softkey import SoftKey

LOGIN = "/api/auth/token/"
MFA = "/api/auth/mfa/"
SECOND_STEP = MFA + "login/"
PASSWORD = "s3cret-pass!"


@pytest.fixture(autouse=True)
def _generous_limits(monkeypatch):
    # DRF copies the rates onto the class at import, so settings overrides don't reach them.
    monkeypatch.setattr(
        SimpleRateThrottle,
        "THROTTLE_RATES",
        {**SimpleRateThrottle.THROTTLE_RATES, "auth": "1000/min", "mfa": "1000/min"},
    )


def code(secret: str, step: int = 0) -> str:
    """The app's code for now (step 0), or the 30-second step before or after."""
    return format_hotp_value(hotp_value(secret, int(time.time()) // 30 + step))


def set_up_app(client) -> tuple[str, list[str]]:
    secret = client.post(MFA + "totp/setup/").json()["secret"]
    res = client.post(MFA + "totp/", {"code": code(secret), "password": PASSWORD})
    assert res.status_code == 201, res.content
    return secret, res.json()["recovery_codes"]


def add_key(client, name: str, key: SoftKey | None = None):
    key = key or SoftKey()
    options = client.post(MFA + "keys/options/").json()
    res = client.post(
        MFA + "keys/",
        {"name": name, "credential": key.create(options), "password": PASSWORD},
        format="json",
    )
    return key, res


def sign_in(username="alice", password=PASSWORD):
    return APIClient().post(LOGIN, {"username": username, "password": password}, format="json")


def mfa_token(username="alice") -> str:
    body = sign_in(username).json()
    assert body["mfa_required"] is True, body
    return body["mfa_token"]


def second_step(token, **body):
    return APIClient().post(SECOND_STEP, {"mfa_token": token, **body}, format="json")


def bearer(access: str) -> APIClient:
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    return client


def overview(client) -> dict:
    return client.get(MFA).json()


OFF = {"enabled": False, "totp": None, "keys": [], "recovery_codes": None}


def test_2fa_is_wired_in():
    assert "foundation.mfa" in settings.INSTALLED_APPS
    assert settings.MFA_TOTP_ISSUER == "RAG Lab"


def test_without_2fa_signing_in_is_unchanged(auth_api):
    assert overview(auth_api) == OFF
    assert set(sign_in().json()) == {"access"}


def test_2fa_routes_need_sign_in(db):
    assert APIClient().get(MFA).status_code == 401


def test_at_0015_05_i_add_an_authenticator_app(auth_api):
    setup = auth_api.post(MFA + "totp/setup/").json()
    assert setup["url"].startswith("otpauth://totp/")
    assert "issuer=RAG%20Lab" in setup["url"]
    assert "<svg" in setup["svg"]

    res = auth_api.post(MFA + "totp/", {"code": code(setup["secret"]), "password": PASSWORD})
    assert res.status_code == 201
    codes = res.json()["recovery_codes"]
    assert len(codes) == 10

    seen = overview(auth_api)
    assert seen["enabled"] is True
    assert seen["recovery_codes"] == {"left": 10, "total": 10}
    # Shown once: never again in the overview.
    assert not any(c in str(seen) for c in codes)


def test_at_0015_05_a_wrong_code_or_password_doesnt_turn_it_on(auth_api, user):
    secret = auth_api.post(MFA + "totp/setup/").json()["secret"]
    wrong = format_hotp_value((int(code(secret)) + 1) % 1_000_000)
    assert auth_api.post(MFA + "totp/", {"code": wrong, "password": PASSWORD}).status_code == 400
    assert auth_api.post(MFA + "totp/", {"code": code(secret), "password": "x"}).status_code == 400
    assert not Authenticator.objects.filter(user=user).exists()


def test_at_0015_06_with_2fa_my_password_alone_isnt_enough(auth_api):
    set_up_app(auth_api)
    body = sign_in().json()
    assert body["mfa_required"] is True
    assert set(body["methods"]) == {"totp", "recovery_codes"}
    assert "access" not in body and "refresh" not in body
    # The second step's token isn't a JWT.
    assert bearer(body["mfa_token"]).get("/api/auth/me/").status_code == 401
    # And a wrong password still says only that.
    assert sign_in(password="not-mine").status_code == 401


def test_at_0015_07_a_code_finishes_signing_in(auth_api):
    secret, _ = set_up_app(auth_api)
    res = second_step(mfa_token(), code=code(secret))
    assert res.status_code == 200, res.content
    tokens = res.json()
    assert bearer(tokens["access"]).get("/api/auth/me/").json()["username"] == "alice"
    # The refresh token came in its cookie (spec 0017), and works.
    assert set(tokens) == {"access"}
    browser = APIClient(headers={"X-Requested-With": "XMLHttpRequest"})
    browser.cookies = res.cookies
    refreshed = browser.post(LOGIN + "refresh/")
    assert refreshed.status_code == 200


def test_at_0015_08_a_recovery_code_works_once(auth_api):
    _, recovery = set_up_app(auth_api)
    assert second_step(mfa_token(), code=recovery[0]).status_code == 200
    assert second_step(mfa_token(), code=recovery[0]).status_code == 400
    assert overview(auth_api)["recovery_codes"] == {"left": 9, "total": 10}


def test_at_0015_09_guessing_codes_locks_the_second_step(auth_api):
    secret, _ = set_up_app(auth_api)
    token = mfa_token()
    wrong = format_hotp_value((int(code(secret)) + 500_000) % 1_000_000)
    for _ in range(5):
        assert second_step(token, code=wrong).status_code == 400
    res = second_step(token, code=code(secret))
    assert res.status_code == 403
    assert res.json()["code"] == "locked"
    # Starting again with the password doesn't unlock it.
    assert second_step(mfa_token(), code=code(secret, step=1)).status_code == 403


def test_at_0015_10_i_add_rename_and_remove_a_key_and_sign_in_with_it(auth_api):
    key, first = add_key(auth_api, "Laptop")
    assert first.status_code == 201, first.content
    assert len(first.json()["recovery_codes"]) == 10
    url = f"{MFA}keys/{first.json()['id']}/"
    assert auth_api.patch(url, {"name": "Work laptop"}, format="json").status_code == 200
    assert [k["name"] for k in overview(auth_api)["keys"]] == ["Work laptop"]

    token = mfa_token()
    options = APIClient().post(SECOND_STEP + "key-options/", {"mfa_token": token}, format="json")
    assert options.status_code == 200
    res = second_step(token, credential=key.get(options.json()))
    assert res.status_code == 200, res.content

    assert auth_api.delete(url, {"password": "nope"}, format="json").status_code == 400
    assert auth_api.delete(url, {"password": PASSWORD}, format="json").status_code == 204
    assert overview(auth_api) == OFF


def test_at_0015_11_removing_the_last_factor_turns_2fa_off(auth_api, user):
    set_up_app(auth_api)
    res = auth_api.delete(MFA + "totp/", {"password": PASSWORD}, format="json")
    assert res.status_code == 204
    assert overview(auth_api) == OFF
    assert not Authenticator.objects.filter(user=user).exists()
    assert set(sign_in().json()) == {"access"}


def test_at_0015_12_changes_need_my_password(auth_api):
    set_up_app(auth_api)
    res = auth_api.delete(MFA + "totp/", {"password": "not-my-password"}, format="json")
    assert res.status_code == 400
    assert res.json() == {"password": ["That isn't your password."]}
    assert overview(auth_api)["enabled"] is True


def test_at_0015_13_only_my_own_keys(auth_api, other_user):
    theirs = APIClient()
    theirs.force_authenticate(other_user)
    _, res = add_key(theirs, "Their key")
    key = Authenticator.objects.get(pk=res.json()["id"])

    assert overview(auth_api)["keys"] == []
    url = f"{MFA}keys/{key.pk}/"
    assert auth_api.patch(url, {"name": "Mine now"}, format="json").status_code == 404
    assert auth_api.delete(url, {"password": PASSWORD}, format="json").status_code == 404
    # Removing "the" app removes only mine, of which there is none.
    assert auth_api.delete(MFA + "totp/", {"password": PASSWORD}, format="json").status_code == 404
    key.refresh_from_db()
    assert key.data["name"] == "Their key"
    assert overview(theirs)["enabled"] is True


def test_at_0015_14_new_recovery_codes_replace_the_old_ones(auth_api):
    _, old = set_up_app(auth_api)
    res = auth_api.post(MFA + "recovery-codes/", {"password": PASSWORD}, format="json")
    assert res.status_code == 200
    new = res.json()["recovery_codes"]
    assert len(new) == 10 and not set(new) & set(old)
    assert second_step(mfa_token(), code=old[0]).status_code == 400
    assert second_step(mfa_token(), code=new[0]).status_code == 200


def test_at_0015_17_the_django_admin_asks_for_a_code_too(db, client):
    boss = get_user_model().objects.create_superuser("boss", password=PASSWORD)
    boss_api = APIClient()
    boss_api.force_authenticate(boss)
    secret, codes = set_up_app(boss_api)
    assert "Authentication code" in client.get("/admin/login/").content.decode()

    login = {"username": "boss", "password": PASSWORD}
    assert client.post("/admin/login/", login).status_code == 200
    assert "_auth_user_id" not in client.session

    assert client.post("/admin/login/", {**login, "code": code(secret)}).status_code == 302
    assert client.session["_auth_user_id"] == str(boss.pk)

    client.logout()
    assert client.post("/admin/login/", {**login, "code": codes[0]}).status_code == 302
