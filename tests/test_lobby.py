"""Tests for lobby isolation and the two-person kinship vouch flow."""

from __future__ import annotations

from tests.utils import (
    PASSWORD,
    admin_headers,
    auth,
    create_member,
    find_node,
    get_tree,
    lobby_request,
    login,
    pending_requests,
)


def test_lobby_is_sandboxed_and_two_vouches_promote(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    christiana = find_node(tree, "Christiana")

    applicant = lobby_request(
        client, christiana["id"], email="christiana@example.com", full_name="Christiana"
    )
    assert applicant.status_code == 201, applicant.text
    applicant_body = applicant.json()
    applicant_token = applicant_body["access_token"]
    request_id = applicant_body["request_id"]
    assert applicant_body["user"]["status"] == "pending_vouch"
    assert applicant_body["user"]["family_node_id"] is None

    me = client.get("/api/auth/me", headers=auth(applicant_token))
    assert me.status_code == 200
    assert me.json()["status"] == "pending_vouch"

    # The lobby is deliberately blind to all private family surfaces.
    for protected in ("/api/tree", "/api/feed/posts", "/api/verification/requests"):
        response = client.get(protected, headers=auth(applicant_token))
        assert response.status_code == 403, (protected, response.text)

    status = client.get("/api/auth/lobby-status", headers=auth(applicant_token))
    assert status.status_code == 200, status.text
    assert status.json()["status"] == "pending_vouch"
    assert status.json()["approvals_count"] == 0

    # A pending applicant cannot vouch, even for themselves.
    self_vouch = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "I approve myself"},
        headers=auth(applicant_token),
    )
    assert self_vouch.status_code == 403

    queue = pending_requests(client, admin)
    assert len(queue) == 1
    assert queue[0]["claimed_node"]["full_name"] == "Christiana"

    first = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "I know this branch well."},
        headers=auth(admin),
    )
    assert first.status_code == 200, first.text
    first_body = first.json()
    assert first_body["promoted"] is False
    assert first_body["request"]["approvals_count"] == 1
    assert first_body["request"]["has_anchor_vouch"] is True

    duplicate = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={},
        headers=auth(admin),
    )
    assert duplicate.status_code == 409

    # A second verified member supplies the second vouch.
    maria_token, _ = create_member(
        client, admin, tree, "Maria", email="maria.vouch@example.com"
    )
    maria_queue = pending_requests(client, maria_token)
    assert len(maria_queue) == 1
    assert maria_queue[0]["viewer_has_vouched"] is False

    second = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "Welcome back to the family."},
        headers=auth(maria_token),
    )
    assert second.status_code == 200, second.text
    second_body = second.json()
    assert second_body["promoted"] is True
    assert second_body["request"]["status"] == "approved"
    assert second_body["request"]["approvals_count"] == 2

    # The applicant's existing JWT immediately reflects the promotion because
    # roles and status are looked up from the database on every request.
    promoted_me = client.get("/api/auth/me", headers=auth(applicant_token))
    assert promoted_me.status_code == 200
    assert promoted_me.json()["status"] == "active"
    assert promoted_me.json()["role"] == "member"
    assert promoted_me.json()["family_node_id"] == christiana["id"]

    feed = client.get("/api/feed/posts", headers=auth(applicant_token))
    assert feed.status_code == 200, feed.text
    member_tree = get_tree(client, applicant_token)
    claimed_node = find_node(member_tree, "Christiana")
    assert claimed_node["claimed"] is True

    lobby = client.get("/api/auth/lobby-status", headers=auth(applicant_token))
    assert lobby.json()["status"] == "active"

    signed_in = login(client, "christiana@example.com", PASSWORD)
    assert signed_in.status_code == 200

    audit = client.get("/api/feed/audit", headers=auth(admin))
    actions = [item["action"] for item in audit.json()["items"]]
    assert "membership.promoted" in actions
    assert "vouch.recorded" in actions


def test_two_non_keeper_vouches_still_need_the_keeper(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.anchor@example.com"
    )
    maria_token, _ = create_member(
        client, admin, tree, "Maria", email="maria.anchor@example.com"
    )

    christiana = find_node(tree, "Christiana")
    applicant = lobby_request(
        client, christiana["id"], email="waiting@example.com", full_name="Waiting Guest"
    )
    assert applicant.status_code == 201, applicant.text
    request_id = applicant.json()["request_id"]
    applicant_token = applicant.json()["access_token"]

    for token in (alice_token, maria_token):
        response = client.post(
            f"/api/verification/requests/{request_id}/vouch",
            json={},
            headers=auth(token),
        )
        assert response.status_code == 200, response.text
        assert response.json()["promoted"] is False
        assert response.json()["request"]["has_keeper_vouch"] is False

    blocked = client.get("/api/feed/posts", headers=auth(applicant_token))
    assert blocked.status_code == 403
    status = client.get("/api/auth/lobby-status", headers=auth(applicant_token)).json()
    assert status["status"] == "pending_vouch"
    assert status["approvals_count"] == 2
    assert "house keeper must still approve" in status["message"]
    assert status["access_branch"]["full_name"] == "Christiana"

    keeper = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "Keeper confirmation."},
        headers=auth(admin),
    )
    assert keeper.status_code == 200, keeper.text
    assert keeper.json()["promoted"] is True
    assert keeper.json()["request"]["has_keeper_vouch"] is True
    assert keeper.json()["request"]["approvals_count"] == 3


def test_admin_can_reject_a_lobby_request(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    gloria = find_node(tree, "Gloria")
    applicant = lobby_request(
        client, gloria["id"], email="declined@example.com", full_name="Declined Guest"
    )
    assert applicant.status_code == 201, applicant.text
    token = applicant.json()["access_token"]
    request_id = applicant.json()["request_id"]

    rejected = client.post(
        f"/api/verification/requests/{request_id}/reject", headers=auth(admin)
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "rejected"

    assert client.get("/api/feed/posts", headers=auth(token)).status_code == 403
    sign_in = login(client, "declined@example.com", PASSWORD)
    assert sign_in.status_code == 403

    rejected_queue = pending_requests(client, admin)
    assert rejected_queue == []
    history = client.get(
        "/api/verification/requests",
        params={"status": "rejected"},
        headers=auth(admin),
    )
    assert history.status_code == 200
    assert len(history.json()) == 1
