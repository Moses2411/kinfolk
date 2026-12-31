from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from app.config import get_settings

PASSWORD = "Family#Member2024"


def auth(token: str | dict[str, str]) -> dict[str, str]:
    """Accept either a raw JWT or an already-built header mapping."""

    if isinstance(token, dict):
        return token
    return {"Authorization": f"Bearer {token}"}


def login(client: TestClient, email: str, password: str) -> Any:
    return client.post("/api/auth/login", json={"email": email, "password": password})


def admin_login(client: TestClient) -> str:
    settings = get_settings()
    response = login(client, str(settings.admin_email), settings.admin_password)
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def admin_headers(client: TestClient) -> dict[str, str]:
    return auth(admin_login(client))


def get_tree(client: TestClient, token: str) -> dict:
    response = client.get("/api/tree", headers=auth(token))
    assert response.status_code == 200, response.text
    return response.json()


def find_node(tree: dict, name: str, *, generation: int | None = None) -> dict:
    matches = [
        node
        for node in tree["nodes"]
        if node["full_name"] == name
        and (generation is None or node["generation"] == generation)
    ]
    if len(matches) == 1:
        return matches[0]
    if not matches:
        raise AssertionError(f"Node {name!r} not found")
    raise AssertionError(
        f"Node {name!r} is ambiguous; pass generation= (matches: "
        f"{[(node['id'], node['generation']) for node in matches]})"
    )


def create_invite(
    client: TestClient,
    admin_token: str,
    node_id: int,
    *,
    question: str | None = None,
    answer: str | None = None,
    expires_hours: int | None = None,
) -> dict:
    payload: dict = {"family_node_id": node_id}
    if question is not None:
        payload["kinship_challenge_question"] = question
        payload["kinship_challenge_answer"] = answer
    if expires_hours is not None:
        payload["expires_hours"] = expires_hours
    response = client.post(
        "/api/verification/invites", json=payload, headers=auth(admin_token)
    )
    assert response.status_code == 201, response.text
    return response.json()


def claim_invite(
    client: TestClient,
    token: str,
    *,
    email: str,
    full_name: str,
    answer: str | None = None,
) -> Any:
    payload = {
        "token": token,
        "email": email,
        "full_name": full_name,
        "password": PASSWORD,
    }
    if answer is not None:
        payload["kinship_answer"] = answer
    return client.post("/api/auth/claim", json=payload)


def create_member(
    client: TestClient,
    admin_token: str,
    tree: dict,
    node_name: str,
    *,
    email: str,
    full_name: str | None = None,
) -> tuple[str, dict]:
    node = find_node(tree, node_name)
    invite = create_invite(client, admin_token, node["id"])
    response = claim_invite(
        client,
        invite["token"],
        email=email,
        full_name=full_name or node_name,
    )
    assert response.status_code == 201, response.text
    body = response.json()
    return body["access_token"], body["user"]


def lobby_request(
    client: TestClient, node_id: int, *, email: str, full_name: str
) -> Any:
    return client.post(
        "/api/auth/lobby",
        json={
            "full_name": full_name,
            "email": email,
            "password": PASSWORD,
            "claimed_node_id": node_id,
            "relationship_note": "I grew up in this branch and would love to reconnect.",
        },
    )


def pending_requests(client: TestClient, token: str) -> list[dict]:
    response = client.get(
        "/api/verification/requests", params={"status": "pending"}, headers=auth(token)
    )
    assert response.status_code == 200, response.text
    return response.json()
