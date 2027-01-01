"""Tests for the unified home timeline."""

from __future__ import annotations

from tests.utils import admin_headers, auth, create_member, get_tree


def test_home_feed_requires_authentication(client):
    assert client.get("/api/feed/home").status_code == 401


def test_member_home_feed_surfaces_own_family_posts(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.home@example.com"
    )

    home = client.get("/api/feed/home", headers=auth(alice_token))
    assert home.status_code == 200, home.text
    items = home.json()["items"]
    assert items, "a member home feed should never be empty"

    family = [item for item in items if item["source"] == "family"]
    assert family
    assert {item["tree_name"] for item in family} == {"Joseph Edache Family"}
    titles = {item["title"] for item in family}
    assert "Welcome to our family tree" in titles
    assert all(item["tree_visibility"] == tree["visibility"] for item in family)
    assert all(item["viewer_follows"] is False for item in family)


def test_member_home_feed_mixes_followed_public_stories(client, public_atlas):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    token, _ = create_member(
        client, admin, tree, "Alice", email="alice.follow@example.com"
    )

    client.post("/api/discover/families/okonkwo-lineage/follow", headers=auth(token))

    home = client.get("/api/feed/home", headers=auth(token)).json()
    sources = {item["source"] for item in home["items"]}
    assert "family" in sources
    assert "following" in sources

    following = [item for item in home["items"] if item["source"] == "following"]
    assert following
    assert all(item["tree_slug"] == "okonkwo-lineage" for item in following)
    assert all(item["visibility"] == "public" for item in following)
    assert all(item["tree_visibility"] == "public" for item in following)
    assert all(item["viewer_follows"] is True for item in following)
    family = [item for item in home["items"] if item["source"] == "family"]
    assert all(item["viewer_follows"] is False for item in family)

    # Unfollowing is reflected on the next feed read.
    client.post("/api/discover/families/okonkwo-lineage/follow", headers=auth(token))
    after = client.get("/api/feed/home", headers=auth(token)).json()
    assert all(item["viewer_follows"] is False for item in after["items"])
    assert all(item["source"] != "following" for item in after["items"])


def test_explorer_home_feed_falls_back_to_curated_discover(client, public_atlas):
    created = client.post(
        "/api/auth/signup",
        json={
            "full_name": "Fresh Explorer",
            "email": "fresh@example.com",
            "password": "Explorer#2024",
        },
    )
    assert created.status_code == 201, created.text
    token = created.json()["access_token"]

    home = client.get("/api/feed/home", headers=auth(token))
    assert home.status_code == 200, home.text
    items = home.json()["items"]
    assert items, "an empty-network explorer should still see curated stories"
    assert all(item["source"] == "discover" for item in items)
    assert all(item["visibility"] == "public" for item in items)
    assert all(item["tree_visibility"] == "public" for item in items)
    assert all(item["viewer_follows"] is False for item in items)
    # Curated fallback draws from more than one house.
    assert len({item["tree_slug"] for item in items}) > 1

    # Cursor pagination advances the feed.
    page_one = client.get("/api/feed/home", params={"limit": 5}, headers=auth(token)).json()
    assert len(page_one["items"]) == 5
    assert page_one["next_cursor"] is not None
    page_two = client.get(
        "/api/feed/home",
        params={"limit": 5, "before_id": page_one["next_cursor"]},
        headers=auth(token),
    ).json()
    assert page_two["items"]
    assert page_two["items"][0]["id"] not in {item["id"] for item in page_one["items"]}
