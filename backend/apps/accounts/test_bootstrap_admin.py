"""manage.py bootstrap_admin: the first login of a fresh deploy."""

import pytest
from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command


def test_creates_the_admin_once(db, monkeypatch):
    monkeypatch.setenv("ADMIN_USERNAME", "ruan")
    monkeypatch.setenv("ADMIN_PASSWORD", "first-password-123")
    call_command("bootstrap_admin")
    user = get_user_model().objects.get(username="ruan")
    assert user.is_superuser and user.check_password("first-password-123")

    # Every container start runs it again: a changed password must not reset the account.
    monkeypatch.setenv("ADMIN_PASSWORD", "another-password-456")
    call_command("bootstrap_admin")
    user.refresh_from_db()
    assert user.check_password("first-password-123")
    assert get_user_model().objects.count() == 1


def test_refuses_without_credentials(db, monkeypatch):
    monkeypatch.delenv("ADMIN_USERNAME", raising=False)
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    with pytest.raises(CommandError):
        call_command("bootstrap_admin")
