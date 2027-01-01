"""Account recovery: forgot/reset password, token revocation and invite links."""

from __future__ import annotations

from datetime import timedelta
from urllib.parse import parse_qs, urlparse

from sqlalchemy import select

from app.auth import hash_reset_token
from app.models import PasswordResetToken
from app.timeutils import utcnow
from tests.utils import PASSWORD, admin_headers, auth, create_invite, find_node, get_tree, login

SIGNUP_PASSWORD = "Explorer#2024"
NEW_PASSWORD = "FreshStart#2025"


def _signup(client, email="recover@example.com", name="Rita Recover"):
    response = client.post(
        "/api/auth/signup",
        json={"full_name": name, "email": email, "password": SIGNUP_PASSWORD},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _token_from_url(url: str) -> str:
    parsed = urlparse(url)
    return parse_qs(parsed.query)["token"][0]


def test_forgot_password_always_answers_generically_and_emails_known_accounts(
    client, monkeypatch
):
    sent: list[dict] = []

    def capture(to_email: str, full_name: str, reset_url: str) -> None:
        sent.append({"to": to_email, "name": full_name, "url": reset_url})

    monkeypatch.setattr("app.email_service.send_password_reset_email", capture)
    _signup(client)

    unknown = client.post(
        "/api/auth/forgot-password", json={"email": "nobody@example.com"}
    )
    assert unknown.status_code == 202, unknown.text
    assert sent == []

    known = client.post(
        "/api/auth/forgot-password", json={"email": "RECOVER@example.com"}
    )
    assert known.status_code == 202, known.text
    # Same message and shape regardless of whether the account exists.
    assert known.json()["message"] == unknown.json()["message"]
    assert known.json()["dev_reset_url"] is None
    assert len(sent) == 1
    assert sent[0]["to"] == "recover@example.com"
    assert sent[0]["name"] == "Rita Recover"
    assert sent[0]["url"].startswith("http://testserver/reset-password?token=")


def test_reset_password_is_single_use_revokes_old_tokens_and_signs_in(
    client, monkeypatch
):
    sent: list[str] = []
    monkeypatch.setattr(
        "app.email_service.send_password_reset_email",
        lambda _to, _name, url: sent.append(url),
    )
    created = _signup(client)
    old_token = created["access_token"]

    first = client.post("/api/auth/forgot-password", json={"email": "recover@example.com"})
    assert first.status_code == 202
    raw_token = _token_from_url(sent[-1])

    # A second request invalidates the first link.
    client.post("/api/auth/forgot-password", json={"email": "recover@example.com"})
    second_token = _token_from_url(sent[-1])
    assert second_token != raw_token
    superseded = client.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "new_password": NEW_PASSWORD},
    )
    assert superseded.status_code == 400

    weak = client.post(
        "/api/auth/reset-password",
        json={"token": second_token, "new_password": "short"},
    )
    assert weak.status_code == 422

    reset = client.post(
        "/api/auth/reset-password",
        json={"token": second_token, "new_password": NEW_PASSWORD},
    )
    assert reset.status_code == 200, reset.text
    body = reset.json()
    assert body["user"]["email"] == "recover@example.com"
    fresh_token = body["access_token"]

    # Every token issued before the reset is now rejected.
    assert client.get("/api/auth/me", headers=auth(old_token)).status_code == 401
    assert client.get("/api/auth/me", headers=auth(fresh_token)).status_code == 200

    # The link cannot be replayed and the old password no longer works.
    replay = client.post(
        "/api/auth/reset-password",
        json={"token": second_token, "new_password": "Another#Pass2026"},
    )
    assert replay.status_code == 400
    assert login(client, "recover@example.com", SIGNUP_PASSWORD).status_code == 401
    assert login(client, "recover@example.com", NEW_PASSWORD).status_code == 200


def test_expired_reset_token_is_rejected(client, monkeypatch, session_factory):
    sent: list[str] = []
    monkeypatch.setattr(
        "app.email_service.send_password_reset_email",
        lambda _to, _name, url: sent.append(url),
    )
    _signup(client)
    client.post("/api/auth/forgot-password", json={"email": "recover@example.com"})
    raw_token = _token_from_url(sent[-1])

    with session_factory() as db:
        record = db.scalar(
            select(PasswordResetToken).where(
                PasswordResetToken.token_hash == hash_reset_token(raw_token)
            )
        )
        assert record is not None
        record.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()

    expired = client.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "new_password": NEW_PASSWORD},
    )
    assert expired.status_code == 400


def test_change_password_revokes_other_sessions_and_returns_a_fresh_token(client):
    created = _signup(client, email="two-devices@example.com")
    first = created["access_token"]
    second = login(client, "two-devices@example.com", SIGNUP_PASSWORD).json()["access_token"]

    changed = client.post(
        "/api/auth/change-password",
        json={"current_password": SIGNUP_PASSWORD, "new_password": NEW_PASSWORD},
        headers=auth(first),
    )
    assert changed.status_code == 200, changed.text
    body = changed.json()
    assert body["message"]
    fresh = body["access_token"]

    assert client.get("/api/auth/me", headers=auth(first)).status_code == 401
    assert client.get("/api/auth/me", headers=auth(second)).status_code == 401
    assert client.get("/api/auth/me", headers=auth(fresh)).status_code == 200
    assert login(client, "two-devices@example.com", NEW_PASSWORD).status_code == 200


def test_invite_links_point_to_the_claim_route(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    node = find_node(tree, "Alice")
    invite = create_invite(client, admin, node["id"])
    assert invite["invite_url"].startswith("http://testserver/invite/")
    assert invite["token"] in invite["invite_url"]
    assert "?invite=" not in invite["invite_url"]


def test_admin_account_is_flagged_as_platform_moderator(client):
    token = login(client, "moses@kinfolk.app", "Heritage#Moses2024").json()["access_token"]
    me = client.get("/api/auth/me", headers=auth(token)).json()
    assert me["is_platform_admin"] is True
    assert me["is_admin"] is True
    created = _signup(client, email="plain@example.com")
    assert created["user"]["is_platform_admin"] is False
    assert PASSWORD  # keep the shared fixture password import meaningful
