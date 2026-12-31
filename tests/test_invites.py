"""Tests for node-bound, single-use invitations and kinship challenges."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.auth import hash_invite_token
from app.models import InviteToken
from app.timeutils import utcnow
from tests.utils import (
    PASSWORD,
    admin_headers,
    auth,
    claim_invite,
    create_invite,
    find_node,
    get_tree,
    login,
)


def test_claim_single_use_invite_with_kinship_challenge(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice = find_node(tree, "Alice")

    invite = create_invite(
        client,
        admin,
        alice["id"],
        question="What is the family matriarch's first name?",
        answer="Veronica",
    )
    assert invite["family_node"]["full_name"] == "Alice"
    assert invite["challenge_question"].startswith("What is")

    preview = client.get(f"/api/public/invites/{invite['token']}")
    assert preview.status_code == 200, preview.text
    assert preview.json()["requires_answer"] is True
    assert preview.json()["family_node"]["full_name"] == "Alice"

    missing = claim_invite(
        client, invite["token"], email="alice@example.com", full_name="Alice"
    )
    assert missing.status_code == 400

    wrong = claim_invite(
        client,
        invite["token"],
        email="alice@example.com",
        full_name="Alice",
        answer="Joseph",
    )
    assert wrong.status_code == 400

    # A failed challenge must not burn the token.
    invites = client.get("/api/verification/invites", headers=auth(admin)).json()
    matching = next(item for item in invites if item["id"] == invite["id"])
    assert matching["status"] == "active"

    claimed = claim_invite(
        client,
        invite["token"],
        email="alice@example.com",
        full_name="Alice",
        answer="  VERONICA ",
    )
    assert claimed.status_code == 201, claimed.text
    body = claimed.json()
    assert body["user"]["role"] == "member"
    assert body["user"]["status"] == "active"
    assert body["user"]["family_node_id"] == alice["id"]
    member_token = body["access_token"]

    # Single-use: a second claim with the exact same token is refused.
    reused = claim_invite(
        client, invite["token"], email="someone@example.com", full_name="Someone"
    )
    assert reused.status_code == 410

    invites = client.get("/api/verification/invites", headers=auth(admin)).json()
    matching = next(item for item in invites if item["id"] == invite["id"])
    assert matching["status"] == "used"
    assert matching["used_at"] is not None

    # The member can now sign in and sees Alice as claimed in the tree.
    signed_in = login(client, "alice@example.com", PASSWORD)
    assert signed_in.status_code == 200
    member_tree = get_tree(client, member_token)
    alice_node = find_node(member_tree, "Alice")
    assert alice_node["claimed"] is True
    assert alice_node["member_name"] == "Alice"
    assert member_tree["stats"]["claimed_nodes"] == 2  # Moses (admin) + Alice

    public = client.get("/api/public/tree")
    assert public.status_code == 200
    public_alice = next(
        node for node in public.json()["nodes"] if node["full_name"] == "Alice"
    )
    assert public_alice["claimed"] is True


def test_expired_invite_is_rejected(client, session_factory):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    blessing = find_node(tree, "Blessing")
    invite = create_invite(client, admin, blessing["id"])

    with session_factory() as db:
        record = db.scalar(
            select(InviteToken).where(
                InviteToken.token_hash == hash_invite_token(invite["token"])
            )
        )
        assert record is not None
        record.expires_at = utcnow() - timedelta(hours=1)
        db.commit()

    response = claim_invite(
        client, invite["token"], email="late@example.com", full_name="Late Arrival"
    )
    assert response.status_code == 410
    preview = client.get(f"/api/public/invites/{invite['token']}")
    assert preview.status_code == 410


def test_revoked_invite_is_rejected(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    victoria = find_node(tree, "Victoria")
    invite = create_invite(client, admin, victoria["id"])

    revoked = client.delete(
        f"/api/verification/invites/{invite['id']}", headers=auth(admin)
    )
    assert revoked.status_code == 200, revoked.text
    assert revoked.json()["status"] == "revoked"

    claim = claim_invite(
        client, invite["token"], email="victoria@example.com", full_name="Victoria"
    )
    assert claim.status_code == 410

    again = client.delete(
        f"/api/verification/invites/{invite['id']}", headers=auth(admin)
    )
    assert again.status_code == 409


def test_invite_bound_to_already_claimed_node_is_refused(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    maria = find_node(tree, "Maria")
    invite = create_invite(client, admin, maria["id"])
    claim = claim_invite(
        client, invite["token"], email="maria@example.com", full_name="Maria"
    )
    assert claim.status_code == 201

    refused = client.post(
        "/api/verification/invites",
        json={"family_node_id": maria["id"]},
        headers=auth(admin),
    )
    assert refused.status_code == 409


def test_pending_lobby_and_active_invite_cannot_collide(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    victoria = find_node(tree, "Victoria")
    gloria = find_node(tree, "Gloria")

    lobby = client.post(
        "/api/auth/lobby",
        json={
            "full_name": "Victoria",
            "email": "victoria.race@example.com",
            "password": "Family#Member2024",
            "claimed_node_id": victoria["id"],
            "relationship_note": "Fourth-born.",
        },
    )
    assert lobby.status_code == 201, lobby.text

    invite_for_pending_node = client.post(
        "/api/verification/invites",
        json={"family_node_id": victoria["id"]},
        headers=auth(admin),
    )
    assert invite_for_pending_node.status_code == 409

    open_invite = create_invite(client, admin, gloria["id"])
    lobby_against_invite = client.post(
        "/api/auth/lobby",
        json={
            "full_name": "Gloria",
            "email": "gloria.race@example.com",
            "password": "Family#Member2024",
            "claimed_node_id": gloria["id"],
            "relationship_note": "Fifth-born.",
        },
    )
    assert lobby_against_invite.status_code == 409

    # The invitation itself remains usable for its intended holder.
    preview = client.get(f"/api/public/invites/{open_invite['token']}")
    assert preview.status_code == 200
