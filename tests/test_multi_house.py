"""Multi-house membership: invites, vouch joining, active house switching and home."""

from __future__ import annotations

from tests.utils import (
    admin_headers,
    auth,
    create_invite,
    create_member,
    find_node,
    get_tree,
)

PRIMARY_SLUG = "joseph-edache-family"


def _signup(client, *, email: str, name: str):
    response = client.post(
        "/api/auth/signup",
        json={
            "full_name": name,
            "email": email,
            "password": "Explorer#2024",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["access_token"]


def _found_house(client, token: str, *, name: str, root_name: str) -> dict:
    response = client.post(
        "/api/discover/families",
        json={
            "name": name,
            "hometown": "Lagos, Nigeria",
            "root_name": root_name,
            "partner_name": f"{root_name} Partner",
            "cover_theme": "tide",
        },
        headers=auth(token),
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_existing_member_accepts_invite_into_a_second_house_without_new_account(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice = find_node(tree, "Alice")
    another = find_node(tree, "Blessing")
    invite = create_invite(
        client,
        admin,
        alice["id"],
        question="Who is the family matriarch?",
        answer="Veronica",
    )

    member_token = _signup(client, email="founder@example.com", name="Avery Stone")
    founded = _found_house(
        client, member_token, name="The Stone House", root_name="Avery Stone"
    )
    before = client.get("/api/auth/me", headers=auth(member_token)).json()
    primary_node_id = before["family_node_id"]
    assert [m["tree_slug"] for m in before["memberships"]] == ["the-stone-house"]

    wrong = client.post(
        "/api/auth/claim",
        json={"token": invite["token"], "kinship_answer": "Joseph"},
        headers=auth(member_token),
    )
    assert wrong.status_code == 400

    claimed = client.post(
        "/api/auth/claim",
        json={"token": invite["token"], "kinship_answer": "Veronica"},
        headers=auth(member_token),
    )
    assert claimed.status_code == 201, claimed.text
    profile = claimed.json()["user"]
    # The original house remains primary; the second membership is additive.
    assert profile["family_node_id"] == primary_node_id
    assert profile["status"] == "active"
    assert {item["tree_slug"] for item in profile["memberships"]} == {
        "the-stone-house",
        PRIMARY_SLUG,
    }
    invited = next(
        item for item in profile["memberships"] if item["tree_slug"] == PRIMARY_SLUG
    )
    assert invited["node"]["id"] == alice["id"]
    assert invited["role"] == "member"

    # Default active house is still the primary house.
    assert client.get("/api/tree", headers=auth(member_token)).json()["slug"] == "the-stone-house"
    # X-House switches the active context and marks the second place as "you".
    second_view = client.get(
        "/api/tree",
        headers={**auth(member_token), "X-House": PRIMARY_SLUG},
    ).json()
    assert second_view["slug"] == PRIMARY_SLUG
    assert second_view["viewer_node_id"] == alice["id"]
    assert second_view["viewer_role"] == "member"
    you = [node for node in second_view["nodes"] if node["is_you"]]
    assert [node["full_name"] for node in you] == ["Alice"]

    # A used invitation stays single-use, and another invite to the same house
    # is rejected because the account already belongs there.
    reused = client.post(
        "/api/auth/claim",
        json={"token": invite["token"], "kinship_answer": "Veronica"},
        headers=auth(member_token),
    )
    assert reused.status_code == 410
    second_invite = create_invite(client, admin, another["id"])
    duplicate = client.post(
        "/api/auth/claim",
        json={"token": second_invite["token"]},
        headers=auth(member_token),
    )
    assert duplicate.status_code == 409

    # Unknown active-house slugs are rejected.
    unknown = client.get(
        "/api/tree",
        headers={**auth(member_token), "X-House": "not-a-house"},
    )
    assert unknown.status_code == 403


def test_active_member_joins_public_house_by_vouch_and_home_merges_families(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    make_public = client.patch(
        "/api/tree/settings",
        json={"visibility": "public"},
        headers=auth(admin),
    )
    assert make_public.status_code == 200, make_public.text

    relative_token, _ = create_member(
        client, admin, tree, "Blessing", email="blessing@example.com"
    )
    target = find_node(tree, "Alice")

    founder_token = _signup(client, email="founder@example.com", name="Avery Stone")
    founded = _found_house(
        client, founder_token, name="The Stone House", root_name="Avery Stone"
    )
    before = client.get("/api/auth/me", headers=auth(founder_token)).json()
    primary_node_id = before["family_node_id"]

    # Public house profile now advertises the join door to existing members.
    profile = client.get(
        f"/api/discover/families/{PRIMARY_SLUG}", headers=auth(founder_token)
    ).json()
    assert profile["viewer_can_join"] is True
    assert profile["viewer_is_member"] is False

    attached = client.post(
        "/api/auth/lobby-attach",
        json={
            "claimed_node_id": target["id"],
            "relationship_note": "Joining my mother's bloodline as well.",
        },
        headers=auth(founder_token),
    )
    assert attached.status_code == 201, attached.text
    body = attached.json()
    request_id = body["request_id"]
    # Existing members stay active globally while this house reviews.
    assert body["user"]["status"] == "active"
    assert [m["tree_slug"] for m in body["user"]["memberships"]] == ["the-stone-house"]
    status = client.get("/api/auth/lobby-status", headers=auth(founder_token)).json()
    assert status["status"] == "pending_vouch"
    assert status["request_id"] == request_id
    assert status["access_branch"]["id"] == target["id"]
    profile = client.get(
        f"/api/discover/families/{PRIMARY_SLUG}", headers=auth(founder_token)
    ).json()
    assert profile["viewer_can_join"] is False
    assert profile["viewer_request_pending"] is True

    # One vouch is not enough; admin + relative promotion adds the membership.
    first = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "Keeper vouches."},
        headers=auth(admin),
    )
    assert first.status_code == 200, first.text
    assert first.json()["promoted"] is False
    second = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "Branch cousin vouches."},
        headers=auth(relative_token),
    )
    assert second.status_code == 200, second.text
    assert second.json()["promoted"] is True
    assert second.json()["request"]["status"] == "approved"

    after = client.get("/api/auth/me", headers=auth(founder_token)).json()
    assert after["status"] == "active"
    assert after["family_node_id"] == primary_node_id
    assert {item["tree_slug"] for item in after["memberships"]} == {
        "the-stone-house",
        PRIMARY_SLUG,
    }
    joined = next(
        item for item in after["memberships"] if item["tree_slug"] == PRIMARY_SLUG
    )
    assert joined["node"]["id"] == target["id"]
    assert joined["role"] == "member"
    assert joined["access_branch"]["id"] == target["id"]

    # Joined at Alice (generation 1) scopes this membership to Alice's branch.
    scoped_tree = client.get(
        "/api/tree", headers={**auth(founder_token), "X-House": PRIMARY_SLUG}
    ).json()
    assert scoped_tree["viewer_access_branch"]["id"] == target["id"]
    assert scoped_tree["viewer_has_full_access"] is False
    assert {node["full_name"] for node in scoped_tree["nodes"]} == {"Alice", "Shalva"}

    # A branch post makes the primary house appear in the merged family feed.
    branch_post = client.post(
        "/api/feed/posts",
        json={
            "title": "Alice branch note",
            "body": "Visible to the Alice branch.",
            "category": "update",
            "visibility": "private",
            "branch_node_id": target["id"],
        },
        headers=auth(admin),
    )
    assert branch_post.status_code == 201, branch_post.text

    home = client.get("/api/feed/home", headers=auth(founder_token)).json()
    family_items = [item for item in home["items"] if item["source"] == "family"]
    family_tree_ids = {item["tree_id"] for item in family_items}
    assert {founded["tree_id"], tree["tree_id"]}.issubset(family_tree_ids)
    assert "Alice branch note" in [item["title"] for item in family_items]


def test_rejected_join_request_keeps_existing_member_active(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    client.patch(
        "/api/tree/settings",
        json={"visibility": "public"},
        headers=auth(admin),
    )
    target = find_node(tree, "Alice")
    founder_token = _signup(client, email="founder@example.com", name="Avery Stone")
    _found_house(client, founder_token, name="The Stone House", root_name="Avery Stone")

    attached = client.post(
        "/api/auth/lobby-attach",
        json={"claimed_node_id": target["id"], "relationship_note": "Please review."},
        headers=auth(founder_token),
    )
    assert attached.status_code == 201, attached.text
    request_id = attached.json()["request_id"]

    rejected = client.post(
        f"/api/verification/requests/{request_id}/reject",
        headers=auth(admin),
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "rejected"

    after = client.get("/api/auth/me", headers=auth(founder_token)).json()
    assert after["status"] == "active"
    assert [m["tree_slug"] for m in after["memberships"]] == ["the-stone-house"]
    assert client.get("/api/tree", headers=auth(founder_token)).status_code == 200
    assert (
        client.get(
            "/api/tree",
            headers={**auth(founder_token), "X-House": PRIMARY_SLUG},
        ).status_code
        == 403
    )
    profile = client.get(
        f"/api/discover/families/{PRIMARY_SLUG}", headers=auth(founder_token)
    ).json()
    assert profile["viewer_can_join"] is True
    assert profile["viewer_request_pending"] is False
