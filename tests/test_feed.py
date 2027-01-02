"""Tests for the private family feed and audit access."""

from __future__ import annotations

from tests.utils import (
    admin_headers,
    auth,
    create_member,
    find_node,
    get_tree,
    lobby_request,
)


def test_feed_is_private_and_supports_branch_and_category_filters(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.feed@example.com"
    )
    blessing = find_node(tree, "Blessing")
    alice = find_node(tree, "Alice")

    created = client.post(
        "/api/feed/posts",
        json={
            "title": "A new chapter for Shalva",
            "body": "So proud of the woman she is becoming.",
            "category": "milestone",
            "branch_node_id": blessing["id"],
        },
        headers=auth(alice_token),
    )
    assert created.status_code == 201, created.text
    post = created.json()
    assert post["branch_name"] == "Blessing"
    assert post["author_name"] == "Alice"
    assert post["category"] == "milestone"
    assert post["can_delete"] is True
    post_id = post["id"]

    # A branch carrying a family-visible post glows on the lineage payload.
    lineage = get_tree(client, alice_token)
    activity = {item["branch_id"]: item for item in lineage["active_branches"]}
    assert blessing["id"] in activity
    assert activity[blessing["id"]]["post_count"] >= 2
    assert activity[blessing["id"]]["latest_post_at"]

    feed = client.get("/api/feed/posts", headers=auth(alice_token))
    assert feed.status_code == 200
    titles = [item["title"] for item in feed.json()["items"]]
    assert "A new chapter for Shalva" in titles
    assert "Welcome to our family tree" in titles

    blessing_feed = client.get(
        "/api/feed/posts",
        params={"branch_node_id": blessing["id"]},
        headers=auth(alice_token),
    ).json()["items"]
    assert {item["branch_name"] for item in blessing_feed} == {"Blessing"}
    assert "A new chapter for Shalva" in [item["title"] for item in blessing_feed]

    alice_feed = client.get(
        "/api/feed/posts",
        params={"branch_node_id": alice["id"]},
        headers=auth(alice_token),
    )
    assert alice_feed.status_code == 200
    assert alice_feed.json()["items"] == []

    birthdays = client.get(
        "/api/feed/posts",
        params={"category": "birthday"},
        headers=auth(alice_token),
    ).json()["items"]
    assert [item["title"] for item in birthdays] == ["A shared birthday for Adriel & Anaya"]

    page_one = client.get(
        "/api/feed/posts", params={"limit": 1}, headers=auth(alice_token)
    ).json()
    assert len(page_one["items"]) == 1
    assert page_one["next_cursor"] is not None
    page_two = client.get(
        "/api/feed/posts",
        params={"limit": 1, "before_id": page_one["next_cursor"]},
        headers=auth(alice_token),
    ).json()
    assert len(page_two["items"]) == 1
    assert page_two["items"][0]["id"] != page_one["items"][0]["id"]

    deleted = client.delete(f"/api/feed/posts/{post_id}", headers=auth(alice_token))
    assert deleted.status_code == 200
    remaining = client.get("/api/feed/posts", headers=auth(alice_token)).json()["items"]
    assert post_id not in [item["id"] for item in remaining]

    seeded = next(item for item in remaining if item["title"] == "Welcome to our family tree")
    forbidden = client.delete(
        f"/api/feed/posts/{seeded['id']}", headers=auth(alice_token)
    )
    assert forbidden.status_code == 403

    audit = client.get("/api/feed/audit", headers=auth(admin))
    assert audit.status_code == 200
    actions = [item["action"] for item in audit.json()["items"]]
    assert "post.created" in actions
    assert "post.deleted" in actions

    member_audit = client.get("/api/feed/audit", headers=auth(alice_token))
    assert member_audit.status_code == 403

    # Pending applicants never see the feed.
    christiana = find_node(tree, "Christiana")
    applicant = lobby_request(
        client, christiana["id"], email="feed.pending@example.com", full_name="Pending Guest"
    )
    assert applicant.status_code == 201
    denied = client.get(
        "/api/feed/posts", headers=auth(applicant.json()["access_token"])
    )
    assert denied.status_code == 403


def test_tree_reports_story_nodes_from_active_stories_not_posts(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, alice_user = create_member(
        client, admin, tree, "Alice", email="alice.story@example.com"
    )
    alice = find_node(tree, "Alice")
    moses = find_node(tree, "Moses")

    before = get_tree(client, admin)
    # Permanent seeded posts (authored by Moses) never make a node glow.
    assert before["story_nodes"] == []

    created = client.post(
        "/api/feed/posts",
        json={"title": "Alice's update", "body": "Hello from my branch.", "category": "update"},
        headers=auth(alice_token),
    )
    assert created.status_code == 201, created.text

    after_post = get_tree(client, admin)
    post_story_ids = {item["node_id"] for item in after_post["story_nodes"]}
    assert moses["id"] not in post_story_ids
    assert alice["id"] not in post_story_ids

    story = client.post(
        "/api/stories",
        json={"caption": "A moment from Alice."},
        headers=auth(alice_token),
    )
    assert story.status_code == 201, story.text

    after_story = get_tree(client, admin)
    glowing = {item["node_id"]: item for item in after_story["story_nodes"]}
    assert alice["id"] in glowing
    assert moses["id"] not in glowing
    assert glowing[alice["id"]]["story_count"] == 1
    assert glowing[alice["id"]]["expires_at"]

    # The "mine" filter powers the profile page.
    mine = client.get("/api/feed/posts", params={"mine": "true"}, headers=auth(alice_token)).json()
    assert all(item["author_id"] == alice_user["id"] for item in mine["items"])
    assert "Alice's update" in [item["title"] for item in mine["items"]]


def test_comment_replies_and_reactions(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.comment@example.com"
    )

    created = client.post(
        "/api/feed/posts",
        json={"title": "Thread", "body": "Start a conversation.", "category": "update"},
        headers=auth(admin),
    )
    post_id = created.json()["id"]

    top = client.post(
        f"/api/feed/posts/{post_id}/comments",
        json={"body": "First comment"},
        headers=auth(admin),
    )
    assert top.status_code == 201, top.text
    assert top.json()["parent_id"] is None
    top_id = top.json()["id"]

    reply = client.post(
        f"/api/feed/posts/{post_id}/comments",
        json={"body": "A reply", "parent_id": top_id},
        headers=auth(alice_token),
    )
    assert reply.status_code == 201, reply.text
    assert reply.json()["parent_id"] == top_id

    reacted = client.post(f"/api/feed/comments/{top_id}/react", headers=auth(alice_token))
    assert reacted.status_code == 200, reacted.text
    assert reacted.json() == {"reacted": True, "reactions": 1}

    comments = client.get(
        f"/api/feed/posts/{post_id}/comments", headers=auth(alice_token)
    ).json()
    assert len(comments) == 2
    parent_comment = next(c for c in comments if c["parent_id"] is None)
    assert parent_comment["reactions"] == 1
    assert parent_comment["viewer_reacted"] is True
    child = next(c for c in comments if c["parent_id"] == top_id)
    assert child["body"] == "A reply"

    # Replying to a comment on a different post is rejected.
    other = client.post(
        "/api/feed/posts",
        json={"title": "Other", "body": "Another post.", "category": "update"},
        headers=auth(admin),
    ).json()
    bad = client.post(
        f"/api/feed/posts/{other['id']}/comments",
        json={"body": "wrong post", "parent_id": top_id},
        headers=auth(admin),
    )
    assert bad.status_code == 404
