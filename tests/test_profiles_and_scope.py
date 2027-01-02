"""Member profiles, quick family edits, Explore joins and branch scoping."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.models import FamilyStory
from app.timeutils import utcnow
from tests.utils import (
    admin_headers,
    auth,
    create_member,
    find_node,
    get_tree,
    lobby_request,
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


def _make_house_public(client, admin):
    response = client.patch(
        "/api/tree/settings",
        json={"visibility": "public"},
        headers=admin,
    )
    assert response.status_code == 200, response.text


def test_family_profile_settings_and_member_profile_endpoints(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice = find_node(tree, "Alice")

    updated_tree = client.patch(
        "/api/tree/settings",
        json={
            "description": "A close-knit family keeping its stories alive.",
            "motto": "Hold the door open.",
            "cover_theme": "tide",
            "visibility": "public",
        },
        headers=admin,
    )
    assert updated_tree.status_code == 200, updated_tree.text
    settings = updated_tree.json()
    assert settings["description"] == "A close-knit family keeping its stories alive."
    assert settings["motto"] == "Hold the door open."
    assert settings["cover_theme"] == "tide"

    alice_token, alice_user = create_member(
        client, admin, tree, "Alice", email="alice.profile@example.com"
    )
    patch_me = client.patch(
        "/api/auth/me",
        json={
            "bio": "Keeper of the Sunday recipes.",
            "hometown": "Benin City",
        },
        headers=auth(alice_token),
    )
    assert patch_me.status_code == 200, patch_me.text

    # Permanent public post by Alice; it should show on her profile and in the
    # public house page with an author_node_id for profile linking.
    public_post = client.post(
        "/api/feed/posts",
        json={
            "title": "Alice's public update",
            "body": "A story from the Alice branch.",
            "category": "update",
            "visibility": "public",
            "branch_node_id": alice["id"],
        },
        headers=auth(alice_token),
    )
    assert public_post.status_code == 201, public_post.text
    assert public_post.json()["author_node_id"] == alice["id"]

    public_profile = client.get(f"/api/discover/families/{PRIMARY_SLUG}")
    assert public_profile.status_code == 200, public_profile.text
    public_body = public_profile.json()
    assert public_body["family"]["description"] == "A close-knit family keeping its stories alive."
    assert public_body["family"]["cover_theme"] == "tide"
    public_story = next(
        story for story in public_body["stories"] if story["title"] == "Alice's public update"
    )
    assert public_story["author_node_id"] == alice["id"]

    directory = client.get("/api/discover/families", params={"q": "Joseph"}).json()
    card = next(item for item in directory["items"] if item["slug"] == PRIMARY_SLUG)
    assert card["description"] == "A close-knit family keeping its stories alive."
    assert card["cover_theme"] == "tide"

    profile_response = client.get(f"/api/tree/members/{alice['id']}", headers=admin)
    assert profile_response.status_code == 200, profile_response.text
    profile = profile_response.json()
    assert profile["tree_id"] == tree["tree_id"]
    assert profile["tree_slug"] == PRIMARY_SLUG
    assert profile["tree_visibility"] == "public"
    assert profile["cover_theme"] == "tide"
    assert profile["node"]["id"] == alice["id"]
    assert profile["node"]["full_name"] == "Alice"
    assert profile["branch"]["id"] == alice["id"]
    assert profile["claimed"] is True
    assert profile["member_user_id"] == alice_user["id"]
    assert profile["role"] == "member"
    assert profile["bio"] == "Keeper of the Sunday recipes."
    assert profile["hometown"] == "Benin City"
    assert profile["viewer_can_manage"] is True
    assert profile["is_you"] is False
    assert profile["stats"]["shared_posts"] >= 1
    assert profile["recent_posts"][0]["title"] == "Alice's public update"
    assert profile["recent_posts"][0]["author_node_id"] == alice["id"]

    own_profile = client.get(
        f"/api/tree/members/{alice['id']}", headers=auth(alice_token)
    ).json()
    assert own_profile["is_you"] is True

    open_profile = client.get(
        f"/api/tree/members/{find_node(tree, 'Christiana')['id']}", headers=admin
    )
    assert open_profile.status_code == 200, open_profile.text
    open_body = open_profile.json()
    assert open_body["claimed"] is False
    assert open_body["member_user_id"] is None
    assert open_body["stats"] == {"shared_posts": 0, "active_stories": 0}
    assert open_body["recent_posts"] == []
    assert open_body["branch"]["full_name"] == "Christiana"

    explorer_token = _signup(client, email="curious@example.com", name="Curious Guest")
    denied = client.get(f"/api/tree/members/{alice['id']}", headers=auth(explorer_token))
    assert denied.status_code == 403


def test_explore_join_needs_keeper_plus_one_and_scopes_branch_access(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    _make_house_public(client, admin)

    blessing = find_node(tree, "Blessing")
    alice = find_node(tree, "Alice")
    shalva = find_node(tree, "Shalva")
    ella = find_node(tree, "Ella")

    blessing_token, _ = create_member(
        client, admin, tree, "Blessing", email="blessing.join@example.com"
    )
    explorer_token = _signup(client, email="seeker@example.com", name="Seeker Guest")

    directory = client.get("/api/discover/families", headers=auth(explorer_token)).json()
    card = next(item for item in directory["items"] if item["slug"] == PRIMARY_SLUG)
    assert card["viewer_can_join"] is True
    assert card["viewer_request_pending"] is False
    assert card["viewer_is_member"] is False

    before_profile = client.get(
        f"/api/discover/families/{PRIMARY_SLUG}", headers=auth(explorer_token)
    ).json()
    assert before_profile["viewer_can_join"] is True
    assert before_profile["viewer_request_pending"] is False
    assert before_profile["family"]["viewer_can_join"] is True

    attached = client.post(
        "/api/auth/lobby-attach",
        json={
            "claimed_node_id": shalva["id"],
            "relationship_note": "I belong to the Alice branch.",
        },
        headers=auth(explorer_token),
    )
    assert attached.status_code == 201, attached.text
    attached_body = attached.json()
    request_id = attached_body["request_id"]
    assert attached_body["user"]["status"] == "pending_vouch"

    lobby_status = client.get(
        "/api/auth/lobby-status", headers=auth(attached_body["access_token"])
    ).json()
    assert lobby_status["status"] == "pending_vouch"
    assert lobby_status["claimed_node"]["id"] == shalva["id"]
    assert lobby_status["access_branch"]["id"] == alice["id"]

    pending_profile = client.get(
        f"/api/discover/families/{PRIMARY_SLUG}",
        headers=auth(attached_body["access_token"]),
    ).json()
    assert pending_profile["viewer_can_join"] is False
    assert pending_profile["viewer_request_pending"] is True

    # One member (not the keeper) is not enough.
    first = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "Welcome to the family."},
        headers=auth(blessing_token),
    )
    assert first.status_code == 200, first.text
    assert first.json()["promoted"] is False
    assert first.json()["request"]["has_keeper_vouch"] is False
    assert first.json()["request"]["access_branch"]["id"] == alice["id"]
    assert client.get("/api/tree", headers=auth(explorer_token)).status_code == 403

    # The keeper supplies the required second approval.
    keeper = client.post(
        f"/api/verification/requests/{request_id}/vouch",
        json={"note": "Keeper confirms the Alice branch."},
        headers=admin,
    )
    assert keeper.status_code == 200, keeper.text
    assert keeper.json()["promoted"] is True
    assert keeper.json()["request"]["approvals_count"] == 2
    assert keeper.json()["request"]["has_keeper_vouch"] is True
    assert "Alice branch" in keeper.json()["message"]

    me = client.get("/api/auth/me", headers=auth(explorer_token)).json()
    assert me["status"] == "active"
    assert me["role"] == "member"
    assert me["family_node_id"] == shalva["id"]
    assert len(me["memberships"]) == 1
    membership = me["memberships"][0]
    assert membership["tree_slug"] == PRIMARY_SLUG
    assert membership["node"]["id"] == shalva["id"]
    assert membership["access_branch"]["id"] == alice["id"]

    scoped_tree = get_tree(client, explorer_token)
    assert scoped_tree["viewer_has_full_access"] is False
    assert scoped_tree["viewer_access_branch"]["id"] == alice["id"]
    assert {node["full_name"] for node in scoped_tree["nodes"]} == {"Alice", "Shalva"}

    assert client.get(
        f"/api/tree/members/{alice['id']}", headers=auth(explorer_token)
    ).status_code == 200
    assert client.get(
        f"/api/tree/members/{shalva['id']}", headers=auth(explorer_token)
    ).json()["is_you"] is True
    assert client.get(
        f"/api/tree/members/{blessing['id']}", headers=auth(explorer_token)
    ).status_code == 404
    assert client.get(
        f"/api/tree/nodes/{blessing['id']}", headers=auth(explorer_token)
    ).status_code == 404

    # Permanent posts are branch-scoped: root and other-branch posts stay hidden.
    for title, branch_id in (
        ("Root note", None),
        ("Blessing note", blessing["id"]),
        ("Alice note", alice["id"]),
    ):
        payload = {
            "title": title,
            "body": f"Body for {title}.",
            "category": "update",
            "visibility": "private",
        }
        if branch_id is not None:
            payload["branch_node_id"] = branch_id
        created = client.post(
            "/api/feed/posts", json=payload, headers=admin
        )
        assert created.status_code == 201, created.text

    scoped_feed = client.get(
        "/api/feed/posts", headers=auth(explorer_token)
    ).json()
    feed_titles = [item["title"] for item in scoped_feed["items"]]
    assert "Alice note" in feed_titles
    assert "Root note" not in feed_titles
    assert "Blessing note" not in feed_titles

    auto_branch = client.post(
        "/api/feed/posts",
        json={
            "title": "Scoped auto branch",
            "body": "This belongs to Alice.",
            "category": "update",
        },
        headers=auth(explorer_token),
    )
    assert auto_branch.status_code == 201, auto_branch.text
    assert auto_branch.json()["branch_node_id"] == alice["id"]

    wrong_branch = client.post(
        "/api/feed/posts",
        json={
            "title": "Wrong branch attempt",
            "body": "This should be rejected.",
            "category": "update",
            "branch_node_id": blessing["id"],
        },
        headers=auth(explorer_token),
    )
    assert wrong_branch.status_code == 403

    home = client.get("/api/feed/home", headers=auth(explorer_token)).json()
    home_titles = [item["title"] for item in home["items"]]
    assert "Alice note" in home_titles
    assert "Scoped auto branch" in home_titles
    assert "Root note" not in home_titles
    assert "Blessing note" not in home_titles

    blocked_invite = client.post(
        "/api/verification/invites",
        json={"family_node_id": alice["id"]},
        headers=auth(explorer_token),
    )
    assert blocked_invite.status_code == 403
    assert "Branch-scoped members cannot issue full-house invitations" in blocked_invite.json()["detail"]

    # 24-hour stories are also scoped to visible branch authors, and tree glow
    # only includes stories visible to this member.
    admin_story = client.post(
        "/api/stories", json={"caption": "Keeper story."}, headers=admin
    )
    assert admin_story.status_code == 201, admin_story.text
    blessing_story = client.post(
        "/api/stories", json={"caption": "Blessing story."}, headers=auth(blessing_token)
    )
    assert blessing_story.status_code == 201, blessing_story.text
    scoped_story = client.post(
        "/api/stories", json={"caption": "Shalva story."}, headers=auth(explorer_token)
    )
    assert scoped_story.status_code == 201, scoped_story.text

    all_stories = client.get("/api/stories", headers=admin).json()["items"]
    assert {item["caption"] for item in all_stories} == {
        "Keeper story.",
        "Blessing story.",
        "Shalva story.",
    }
    visible_stories = client.get(
        "/api/stories", headers=auth(explorer_token)
    ).json()["items"]
    assert {item["caption"] for item in visible_stories} == {"Shalva story."}

    scoped_glow = get_tree(client, explorer_token)["story_nodes"]
    assert [item["node_id"] for item in scoped_glow] == [shalva["id"]]
    assert scoped_glow[0]["story_count"] == 1
    assert scoped_glow[0]["expires_at"]

    admin_glow = get_tree(client, admin)["story_nodes"]
    assert shalva["id"] in {item["node_id"] for item in admin_glow}
    assert blessing["id"] in {item["node_id"] for item in admin_glow}

    # Vouch review is branch-scoped too: only the Alice branch request appears,
    # and an outside request cannot be fetched or voted on.
    added = client.post(
        f"/api/tree/nodes/{alice['id']}/children",
        json={"full_name": "Ada Branch", "gender": "female"},
        headers=admin,
    )
    assert added.status_code == 201, added.text
    ada_id = added.json()["node"]["id"]

    inside_request = lobby_request(
        client, ada_id, email="ada.join@example.com", full_name="Ada Joiner"
    )
    assert inside_request.status_code == 201, inside_request.text
    inside_id = inside_request.json()["request_id"]
    outside_request = lobby_request(
        client, ella["id"], email="ella.join@example.com", full_name="Ella Joiner"
    )
    assert outside_request.status_code == 201, outside_request.text
    outside_id = outside_request.json()["request_id"]

    queue = client.get(
        "/api/verification/requests",
        params={"status": "pending"},
        headers=auth(explorer_token),
    )
    assert queue.status_code == 200, queue.text
    items = queue.json()
    assert {item["id"] for item in items} == {inside_id}
    assert items[0]["claimed_node"]["id"] == ada_id
    assert items[0]["access_branch"]["id"] == alice["id"]
    assert items[0]["can_vouch"] is True

    blocked_vouch = client.post(
        f"/api/verification/requests/{outside_id}/vouch",
        json={},
        headers=auth(explorer_token),
    )
    assert blocked_vouch.status_code == 404

    inside_vouch = client.post(
        f"/api/verification/requests/{inside_id}/vouch",
        json={"note": "Welcome to our branch."},
        headers=auth(explorer_token),
    )
    assert inside_vouch.status_code == 200, inside_vouch.text
    assert inside_vouch.json()["promoted"] is False
    assert inside_vouch.json()["request"]["has_keeper_vouch"] is False


def test_story_glow_metadata_clears_when_stories_expire(client, session_factory):
    admin = admin_headers(client)
    admin_node_id = client.get("/api/auth/me", headers=admin).json()["family_node_id"]

    first = client.post(
        "/api/stories", json={"caption": "First temporary glow."}, headers=admin
    )
    assert first.status_code == 201, first.text
    second = client.post(
        "/api/stories", json={"caption": "Second temporary glow."}, headers=admin
    )
    assert second.status_code == 201, second.text

    tree = get_tree(client, admin)
    glowing = {item["node_id"]: item for item in tree["story_nodes"]}
    assert admin_node_id in glowing
    assert glowing[admin_node_id]["story_count"] == 2
    assert glowing[admin_node_id]["latest_story_at"]
    assert glowing[admin_node_id]["expires_at"]

    profile = client.get(
        f"/api/tree/members/{admin_node_id}", headers=admin
    ).json()
    assert profile["stats"]["active_stories"] == 2

    with session_factory() as db:
        rows = list(
            db.scalars(
                select(FamilyStory).where(
                    FamilyStory.id.in_([first.json()["id"], second.json()["id"]])
                )
            ).all()
        )
        assert len(rows) == 2
        for row in rows:
            row.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()

    expired_tree = get_tree(client, admin)
    assert expired_tree["story_nodes"] == []
    expired_profile = client.get(
        f"/api/tree/members/{admin_node_id}", headers=admin
    ).json()
    assert expired_profile["stats"]["active_stories"] == 0
