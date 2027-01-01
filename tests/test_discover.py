"""Tests for the public Heritage Atlas and explorer social features."""

from __future__ import annotations

from tests.utils import auth, login


def signup(client, email="explorer@example.com", name="Avery Stone"):
    return client.post(
        "/api/auth/signup",
        json={
            "full_name": name,
            "email": email,
            "password": "Explorer#2024",
            "hometown": "Bristol, England",
            "bio": "Looking for the stories behind the names.",
        },
    )


def test_directory_lists_public_houses_with_length_and_interaction_ranks(
    client, public_atlas
):
    directory = client.get("/api/discover/families")
    assert directory.status_code == 200, directory.text
    body = directory.json()
    assert body["total"] == 6
    assert all(item["visibility"] == "public" for item in body["items"])
    assert "Joseph Edache Family" not in [item["name"] for item in body["items"]]

    by_legacy = body["items"]
    assert by_legacy[0]["name"] == "The Álvarez–Reyes House"
    assert by_legacy[0]["legacy_rank"] == 1
    assert by_legacy[0]["generations"] == 8
    scores = [item["legacy_score"] for item in by_legacy]
    assert scores == sorted(scores, reverse=True)

    longest = client.get("/api/discover/families", params={"sort": "generations"}).json()
    generations = [item["generations"] for item in longest["items"]]
    assert generations == sorted(generations, reverse=True)
    assert longest["items"][0]["name"] == "The Álvarez–Reyes House"

    interactive = client.get("/api/discover/families", params={"sort": "interaction"}).json()
    interaction_scores = [
        item["stories"] * 25
        + item["reactions"] * 3
        + item["comments"] * 5
        + item["followers"] * 8
        for item in interactive["items"]
    ]
    assert interaction_scores == sorted(interaction_scores, reverse=True)

    search = client.get("/api/discover/families", params={"q": "Enugu"}).json()
    assert search["total"] == 1
    assert search["items"][0]["hometown"] == "Enugu, Nigeria"
    assert search["items"][0]["followers"] >= 1
    assert search["items"][0]["stories"] == 3


def test_public_house_profile_exposes_origin_stories_and_not_private_houses(
    client, public_atlas
):
    profile = client.get("/api/discover/families/alvarez-reyes-house")
    assert profile.status_code == 200, profile.text
    body = profile.json()
    assert body["family"]["generations"] == 8
    assert body["family"]["hometown"] == "Sevilla, Spain"
    assert body["family"]["legacy_rank"] == 1
    assert body["origin_story"].startswith("A house built around a courtyard")
    assert len(body["branches"]) == 5
    assert len(body["generation_breakdown"]) == 8
    assert sum(slice_["count"] for slice_ in body["generation_breakdown"]) == body["family"]["lives"]
    assert len(body["stories"]) == 3
    assert body["stories"][0]["reactions"] >= 1
    assert body["stories"][0]["comments"]
    assert body["viewer_can_join"] is False  # archive-only demonstration house

    tree = client.get("/api/discover/families/alvarez-reyes-house/tree")
    assert tree.status_code == 200
    assert len(tree.json()["nodes"]) == body["family"]["lives"]

    private = client.get("/api/discover/families/joseph-edache-family")
    assert private.status_code == 404
    private_tree = client.get("/api/discover/families/joseph-edache-family/tree")
    assert private_tree.status_code == 404


def test_explorer_signup_can_follow_react_and_comment_but_not_enter_private_trees(
    client, public_atlas
):
    created = signup(client)
    assert created.status_code == 201, created.text
    body = created.json()
    token = body["access_token"]
    assert body["user"]["role"] == "explorer"
    assert body["user"]["is_explorer"] is True
    assert body["user"]["family_node_id"] is None

    assert client.get("/api/tree", headers=auth(token)).status_code == 403
    assert client.get("/api/feed/posts", headers=auth(token)).status_code == 403

    follow = client.post(
        "/api/discover/families/okonkwo-lineage/follow", headers=auth(token)
    )
    assert follow.status_code == 200, follow.text
    assert follow.json()["following"] is True
    followers_after = follow.json()["followers"]
    unfollow = client.post(
        "/api/discover/families/okonkwo-lineage/follow", headers=auth(token)
    )
    assert unfollow.json() == {
        "following": False,
        "followers": followers_after - 1,
    }
    client.post("/api/discover/families/okonkwo-lineage/follow", headers=auth(token))

    directory = client.get("/api/discover/families", headers=auth(token)).json()
    okonkwo = next(item for item in directory["items"] if item["slug"] == "okonkwo-lineage")
    assert okonkwo["is_following"] is True

    profile = client.get(
        "/api/discover/families/okonkwo-lineage", headers=auth(token)
    ).json()
    story = profile["stories"][0]
    before = story["reactions"]
    reacted = client.post(
        f"/api/discover/posts/{story['id']}/react", headers=auth(token)
    )
    assert reacted.status_code == 200, reacted.text
    assert reacted.json()["reacted"] is True
    assert reacted.json()["reactions"] == before + 1
    unreacted = client.post(
        f"/api/discover/posts/{story['id']}/react", headers=auth(token)
    )
    assert unreacted.json()["reacted"] is False
    assert unreacted.json()["reactions"] == before

    comment = client.post(
        f"/api/discover/posts/{story['id']}/comments",
        json={"body": "This story made the house feel alive."},
        headers=auth(token),
    )
    assert comment.status_code == 201, comment.text
    assert comment.json()["author_name"] == "Avery Stone"
    comments = client.get(f"/api/discover/posts/{story['id']}/comments").json()
    assert any(item["body"] == "This story made the house feel alive." for item in comments)

    # Explorer accounts are not family gatekeepers and cannot see the audit log.
    assert client.get("/api/feed/audit", headers=auth(token)).status_code == 403


def test_explorer_can_found_a_new_house_and_becomes_its_admin(client, public_atlas):
    created = signup(client, email="founder@example.com", name="Avery Stone")
    token = created.json()["access_token"]

    founded = client.post(
        "/api/discover/families",
        json={
            "name": "The Stone–Hale House",
            "hometown": "Bath, England",
            "founded_year": 1891,
            "motto": "Small rooms, wide welcome.",
            "origin_story": (
                "A house that began above a bookshop and kept the door open "
                "for anyone who needed a chair."
            ),
            "cover_theme": "tide",
            "root_name": "Avery Stone",
            "partner_name": "Rowan Hale",
        },
        headers=auth(token),
    )
    assert founded.status_code == 201, founded.text
    founded_body = founded.json()
    assert founded_body["slug"] == "the-stone-hale-house"

    me = client.get("/api/auth/me", headers=auth(token)).json()
    assert me["role"] == "tree_admin"
    assert me["is_admin"] is True
    assert me["family_node_id"] is not None

    tree = client.get("/api/tree", headers=auth(token))
    assert tree.status_code == 200, tree.text
    tree_body = tree.json()
    assert tree_body["name"] == "The Stone–Hale House"
    assert tree_body["hometown"] == "Bath, England"
    assert tree_body["visibility"] == "public"
    assert {root["full_name"] for root in tree_body["roots"]} == {"Avery Stone", "Rowan Hale"}
    assert tree_body["stats"]["total_nodes"] == 2

    directory_response = client.get(
        "/api/discover/families", params={"q": "Bath"}, headers=auth(token)
    )
    directory = directory_response.json()
    assert directory["total"] == 1
    card = directory["items"][0]
    assert card["claimed_members"] == 1
    assert card["viewer_is_member"] is True

    profile = client.get(f"/api/discover/families/{founded_body['slug']}", headers=auth(token)).json()
    assert profile["viewer_can_join"] is False
    assert profile["viewer_is_member"] is True
    assert len(profile["stories"]) == 1
    assert profile["stories"][0]["title"].startswith("The Stone–Hale House enters")

    child = client.post(
        f"/api/tree/nodes/{me['family_node_id']}/children",
        json={"full_name": "Wren Stone", "gender": "other"},
        headers=auth(token),
    )
    assert child.status_code == 201, child.text

    refreshed_profile = client.get(
        f"/api/discover/families/{founded_body['slug']}"
    ).json()
    assert refreshed_profile["family"]["lives"] == 3
    assert refreshed_profile["family"]["generations"] == 2

    # An active member can found another house and keep both memberships.
    second = client.post(
        "/api/discover/families",
        json={"name": "Another House", "hometown": "York"},
        headers=auth(token),
    )
    assert second.status_code == 201, second.text
    assert second.json()["slug"] == "another-house"
    memberships = client.get("/api/auth/me", headers=auth(token)).json()["memberships"]
    assert {item["tree_slug"] for item in memberships} == {
        "the-stone-hale-house",
        "another-house",
    }
    # Without an explicit house the primary house remains the active one.
    assert client.get("/api/tree", headers=auth(token)).json()["slug"] == "the-stone-hale-house"
    assert (
        client.get(
            "/api/tree",
            headers={**auth(token), "X-House": "another-house"},
        ).json()["slug"]
        == "another-house"
    )


def test_explorer_login_returns_explorer_profile(client, public_atlas):
    created = signup(client, email="returning@example.com", name="Returning Explorer")
    assert created.status_code == 201
    signed_in = login(client, "returning@example.com", "Explorer#2024")
    assert signed_in.status_code == 200
    assert signed_in.json()["user"]["role"] == "explorer"


def test_explorer_can_attach_to_a_public_house_lobby_without_a_new_account(
    client, public_atlas
):
    founder = signup(client, email="keeper@example.com", name="Keeper Stone")
    founder_token = founder.json()["access_token"]
    founded = client.post(
        "/api/discover/families",
        json={
            "name": "The Harbour House",
            "hometown": "Whitby, England",
            "root_name": "Keeper Stone",
            "partner_name": "Rowan Stone",
            "cover_theme": "tide",
        },
        headers=auth(founder_token),
    )
    assert founded.status_code == 201, founded.text
    slug = founded.json()["slug"]

    applicant = signup(client, email="seeker@example.com", name="Sea Seeker")
    applicant_token = applicant.json()["access_token"]
    public_tree = client.get(f"/api/discover/families/{slug}/tree").json()
    unclaimed = next(node for node in public_tree["nodes"] if not node["claimed"])
    attach = client.post(
        "/api/auth/lobby-attach",
        json={
            "claimed_node_id": unclaimed["id"],
            "relationship_note": "I grew up around this harbour and would love to belong.",
        },
        headers=auth(applicant_token),
    )
    assert attach.status_code == 201, attach.text
    assert attach.json()["user"]["status"] == "pending_vouch"
    assert attach.json()["user"]["role"] == "pending_vouch"
    assert attach.json()["request_id"]

    assert client.get("/api/tree", headers=auth(applicant_token)).status_code == 403
    status = client.get("/api/auth/lobby-status", headers=auth(applicant_token)).json()
    assert status["status"] == "pending_vouch"
    assert status["approvals_count"] == 0

    queue = client.get(
        "/api/verification/requests?status=pending", headers=auth(founder_token)
    ).json()
    assert len(queue) == 1
    assert queue[0]["claimant_name"] == "Sea Seeker"
    assert queue[0]["claimed_node"]["id"] == unclaimed["id"]


def test_house_settings_can_publish_the_private_tree_to_the_atlas(client):
    from tests.utils import admin_headers

    admin = admin_headers(client)
    listed = client.patch(
        "/api/tree/settings",
        json={
            "hometown": "Lagos, Nigeria",
            "motto": "The door is always open.",
            "visibility": "public",
            "cover_theme": "olive",
        },
        headers=auth(admin),
    )
    assert listed.status_code == 200, listed.text
    assert listed.json()["visibility"] == "public"
    assert listed.json()["hometown"] == "Lagos, Nigeria"

    directory = client.get("/api/discover/families", params={"q": "Lagos"}).json()
    assert directory["total"] == 1
    assert directory["items"][0]["name"] == "Joseph Edache Family"
    assert directory["items"][0]["claimed_members"] == 1

    hidden = client.patch(
        "/api/tree/settings",
        json={"visibility": "private"},
        headers=auth(admin),
    )
    assert hidden.status_code == 200
    assert client.get("/api/discover/families").json()["total"] == 0


def test_public_house_posts_can_be_shared_to_the_house_archive(client, public_atlas):
    founder = signup(client, email="storykeeper@example.com", name="Story Keeper")
    token = founder.json()["access_token"]
    founded = client.post(
        "/api/discover/families",
        json={
            "name": "The Story House",
            "hometown": "York, England",
            "root_name": "Story Keeper",
            "partner_name": "Aster Keeper",
            "cover_theme": "plum",
        },
        headers=auth(token),
    )
    assert founded.status_code == 201, founded.text
    slug = founded.json()["slug"]
    me = client.get("/api/auth/me", headers=auth(token)).json()

    branch = client.post(
        f"/api/tree/nodes/{me['family_node_id']}/children",
        json={"full_name": "First Branch", "gender": "other"},
        headers=auth(token),
    )
    assert branch.status_code == 201
    branch_id = branch.json()["node"]["id"]

    public_post = client.post(
        "/api/feed/posts",
        json={
            "title": "A public memory",
            "body": "This story is for the house archive and the atlas.",
            "category": "memory",
            "branch_node_id": branch_id,
            "visibility": "public",
        },
        headers=auth(token),
    )
    assert public_post.status_code == 201, public_post.text
    assert public_post.json()["visibility"] == "public"

    private_post = client.post(
        "/api/feed/posts",
        json={
            "title": "A private family note",
            "body": "Only our family should see this one.",
            "category": "update",
            "branch_node_id": branch_id,
            "visibility": "private",
        },
        headers=auth(token),
    )
    assert private_post.status_code == 201

    profile = client.get(f"/api/discover/families/{slug}").json()
    titles = [story["title"] for story in profile["stories"]]
    assert "A public memory" in titles
    assert "A private family note" not in titles
    assert profile["stories"][0]["reactions"] == 0


def test_profile_update_and_password_change(client):
    created = signup(client, email="settings@example.com", name="Settings Tester")
    token = created.json()["access_token"]

    updated = client.patch(
        "/api/auth/me",
        json={"full_name": "Settings Updated", "bio": "A new bio.", "hometown": "Cork, Ireland"},
        headers=auth(token),
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["full_name"] == "Settings Updated"
    assert updated.json()["bio"] == "A new bio."
    assert updated.json()["hometown"] == "Cork, Ireland"

    bad_pw = client.post(
        "/api/auth/change-password",
        json={"current_password": "wrong-password", "new_password": "NewPass#123"},
        headers=auth(token),
    )
    assert bad_pw.status_code == 400

    good_pw = client.post(
        "/api/auth/change-password",
        json={"current_password": "Explorer#2024", "new_password": "NewPass#123"},
        headers=auth(token),
    )
    assert good_pw.status_code == 200, good_pw.text

    relogin = login(client, "settings@example.com", "NewPass#123")
    assert relogin.status_code == 200


def test_explorer_can_found_a_house_as_a_grandchild(client):
    created = signup(client, email="grandchild@example.com", name="Grand Child")
    token = created.json()["access_token"]

    founded = client.post(
        "/api/discover/families",
        json={
            "name": "The Grand House",
            "hometown": "Ibadan, Nigeria",
            "generation": 2,
            "birth_order": 3,
            "parent_name": "My Father",
            "root_name": "Grand Child",
        },
        headers=auth(token),
    )
    assert founded.status_code == 201, founded.text

    tree = client.get("/api/tree", headers=auth(token)).json()
    assert tree["stats"]["total_nodes"] == 3  # grandparent + parent + founder

    founder = next(n for n in tree["nodes"] if n["full_name"] == "Grand Child")
    assert founder["generation"] == 2
    assert founder["birth_order"] == 3
    assert founder["parent_node_id"] is not None

    parent = next(n for n in tree["nodes"] if n["id"] == founder["parent_node_id"])
    assert parent["full_name"] == "My Father"
    assert parent["generation"] == 1

    root = next(n for n in tree["nodes"] if n["generation"] == 0)
    assert root["full_name"] == "Grandparent"
