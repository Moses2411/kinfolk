"""Public-launch surfaces: highlights, following, lobby gating, reporting/moderation."""

from __future__ import annotations

from tests.utils import admin_headers, auth, find_node, get_tree, lobby_request

PASSWORD = "Explorer#2024"
HOUSE = "alvarez-reyes-house"


def _signup(client, email: str, name: str):
    response = client.post(
        "/api/auth/signup",
        json={"full_name": name, "email": email, "password": PASSWORD},
    )
    assert response.status_code == 201, response.text
    return response.json()["access_token"]


def _public_story(client, slug: str = HOUSE) -> tuple[dict, dict]:
    profile = client.get(f"/api/discover/families/{slug}").json()
    story = profile["stories"][0]
    return profile, story


def test_highlights_expose_platform_totals_featured_houses_and_stories(
    client, public_atlas
):
    response = client.get("/api/discover/highlights")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["stats"]["houses"] == 6
    assert body["stats"]["lives"] > 50
    assert body["stats"]["generations"] >= 3
    assert body["stats"]["stories"] > 0
    assert len(body["featured"]) == 3
    assert body["featured"][0]["is_featured"] is True
    assert len(body["stories"]) == 4
    for story in body["stories"]:
        assert story["tree_slug"]
        assert story["tree_name"]
        assert story["title"]
    # Featured houses are masked for guests.
    assert body["featured"][0]["is_following"] is False


def test_following_feed_lists_only_houses_the_viewer_follows(client, public_atlas):
    token = _signup(client, "follower@example.com", "Fiona Follower")
    assert client.get("/api/discover/following").status_code == 401
    assert client.get("/api/discover/following", headers=auth(token)).json() == {
        "items": []
    }

    for slug in (HOUSE, "okonkwo-lineage"):
        followed = client.post(
            f"/api/discover/families/{slug}/follow", headers=auth(token)
        )
        assert followed.status_code == 200, followed.text

    items = client.get("/api/discover/following", headers=auth(token)).json()["items"]
    slugs = [item["slug"] for item in items]
    assert slugs == ["okonkwo-lineage", HOUSE]  # most recently followed first
    assert all(item["is_following"] for item in items)

    client.post(f"/api/discover/families/{HOUSE}/follow", headers=auth(token))
    items = client.get("/api/discover/following", headers=auth(token)).json()["items"]
    assert [item["slug"] for item in items] == ["okonkwo-lineage"]


def test_pending_vouch_account_is_confined_to_the_lobby(client, public_atlas):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice = find_node(tree, "Alice")
    pending = lobby_request(
        client, alice["id"], email="waiting@example.com", full_name="Waiting Relative"
    )
    assert pending.status_code == 201, pending.text
    token = pending.json()["access_token"]
    assert pending.json()["user"]["status"] == "pending_vouch"

    # The public Atlas stays readable, but feed and social actions are closed
    # until two members vouch for the account.
    assert client.get(f"/api/discover/families/{HOUSE}").status_code == 200
    assert client.get("/api/discover/following", headers=auth(token)).status_code == 403
    assert client.get("/api/feed/home", headers=auth(token)).status_code == 403
    assert (
        client.post(
            f"/api/discover/families/{HOUSE}/follow", headers=auth(token)
        ).status_code
        == 403
    )

    status = client.get("/api/auth/lobby-status", headers=auth(token))
    assert status.status_code == 200, status.text
    body = status.json()
    assert body["status"] == "pending_vouch"
    assert body["claimed_node"]["full_name"] == "Alice"
    assert body["approvals_required"] == 2
    assert body["approvals_count"] == 0
    assert body["request_id"] == pending.json()["request_id"]


def test_public_story_and_comment_reports_flow_to_platform_moderation(
    client, public_atlas
):
    reporter = _signup(client, "reporter@example.com", "Rosa Reporter")
    other = _signup(client, "commenter@example.com", "Carl Commenter")
    profile, story = _public_story(client)
    story_id = story["id"]
    second_story = next(item for item in profile["stories"] if item["id"] != story_id)

    # Create a fresh comment so the reporter is never the author.
    comment = client.post(
        f"/api/discover/posts/{story_id}/comments",
        json={"body": "A comment that will be reported."},
        headers=auth(other),
    )
    assert comment.status_code == 201, comment.text
    comment_id = comment.json()["id"]

    # Authors cannot report their own comments.
    own = client.post(
        f"/api/discover/comments/{comment_id}/report",
        json={"reason": "testing"},
        headers=auth(other),
    )
    assert own.status_code == 400

    # Guests cannot report.
    assert (
        client.post(
            f"/api/discover/posts/{story_id}/report", json={"reason": "spam"}
        ).status_code
        == 401
    )

    post_report = client.post(
        f"/api/discover/posts/{story_id}/report",
        json={"reason": "Contains personal information."},
        headers=auth(reporter),
    )
    assert post_report.status_code == 201, post_report.text
    duplicate = client.post(
        f"/api/discover/posts/{story_id}/report",
        json={"reason": "Again"},
        headers=auth(reporter),
    )
    assert duplicate.status_code == 409
    comment_report = client.post(
        f"/api/discover/comments/{comment_id}/report",
        json={"reason": "Unkind comment."},
        headers=auth(reporter),
    )
    assert comment_report.status_code == 201, comment_report.text
    assert (
        client.post(
            f"/api/discover/comments/{comment_id}/report",
            json={"reason": "Again"},
            headers=auth(reporter),
        ).status_code
        == 409
    )

    # Non-moderators cannot read the queue.
    assert client.get("/api/moderation/reports", headers=auth(reporter)).status_code == 403

    moderator = admin_headers(client)
    queue = client.get("/api/moderation/reports", headers=auth(moderator))
    assert queue.status_code == 200, queue.text
    body = queue.json()
    assert body["open_count"] == 2
    by_kind = {item["kind"]: item for item in body["items"]}
    assert by_kind["post"]["excerpt"].startswith(story["body"][:20])
    assert by_kind["post"]["tree_slug"] == HOUSE
    assert by_kind["comment"]["excerpt"] == "A comment that will be reported."

    # Dismiss the story report: the story stays public and the report closes.
    dismissed = client.post(
        f"/api/moderation/reports/post/{by_kind['post']['id']}/resolve",
        json={"action": "dismiss", "note": "No policy breach."},
        headers=auth(moderator),
    )
    assert dismissed.status_code == 200, dismissed.text
    assert dismissed.json()["report"]["status"] == "dismissed"
    assert dismissed.json()["report"]["resolution_note"] == "No policy breach."
    again = client.post(
        f"/api/moderation/reports/post/{by_kind['post']['id']}/resolve",
        json={"action": "dismiss"},
        headers=auth(moderator),
    )
    assert again.status_code == 409

    # Action the comment report: the comment is hidden everywhere.
    hidden = client.post(
        f"/api/moderation/reports/comment/{by_kind['comment']['id']}/resolve",
        json={"action": "remove", "note": "Breaks community guidelines."},
        headers=auth(moderator),
    )
    assert hidden.status_code == 200, hidden.text
    resolved = hidden.json()["report"]
    assert resolved["status"] == "actioned"
    assert resolved["action_taken"] == "hidden"
    assert resolved["content_visible"] is False

    comments = client.get(f"/api/discover/posts/{story_id}/comments").json()
    assert comment_id not in [item["id"] for item in comments]
    react = client.post(
        f"/api/discover/comments/{comment_id}/react", headers=auth(other)
    )
    assert react.status_code == 404

    # Now remove a second public story: the moderator withdraws it and it
    # disappears from the public house profile and from social actions.
    target_story_id = second_story["id"]
    flagged = client.post(
        f"/api/discover/posts/{target_story_id}/report",
        json={"reason": "Should be withdrawn."},
        headers=auth(reporter),
    )
    assert flagged.status_code == 201, flagged.text

    queue = client.get("/api/moderation/reports", headers=auth(moderator)).json()
    open_post_reports = [
        item
        for item in queue["items"]
        if item["kind"] == "post" and item["target_id"] == target_story_id
    ]
    assert len(open_post_reports) == 1
    removed = client.post(
        f"/api/moderation/reports/post/{open_post_reports[0]['id']}/resolve",
        json={"action": "remove", "note": "Withdrawn from the Atlas."},
        headers=auth(moderator),
    )
    assert removed.status_code == 200, removed.text
    assert removed.json()["report"]["status"] == "actioned"
    assert removed.json()["report"]["action_taken"] == "made_private"
    assert removed.json()["report"]["content_visible"] is False
    profile_after = client.get(f"/api/discover/families/{HOUSE}").json()
    assert target_story_id not in [item["id"] for item in profile_after["stories"]]
    assert (
        client.post(
            f"/api/discover/posts/{target_story_id}/react", headers=auth(reporter)
        ).status_code
        == 404
    )

    final_queue = client.get("/api/moderation/reports", headers=auth(moderator)).json()
    assert final_queue["open_count"] == 0


def test_sliding_window_limiter_resets_after_the_window():
    from app.ratelimit import SlidingWindowLimiter

    limiter = SlidingWindowLimiter(max_events=2, window_seconds=60)
    assert limiter.allow("ip") is True
    assert limiter.allow("ip") is True
    assert limiter.allow("ip") is False
    assert limiter.allow("other-ip") is True
    limiter.reset("ip")
    assert limiter.allow("ip") is True
