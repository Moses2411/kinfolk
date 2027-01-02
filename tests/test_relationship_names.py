"""Relationship-qualified author names inside a family house."""

from __future__ import annotations

from tests.utils import admin_headers, auth, create_member, get_tree


def test_family_authors_are_named_by_relationship_in_feed_stories_and_comments(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    david_token, _ = create_member(
        client, admin, tree, "David", email="david.relations@example.com"
    )

    post = client.post(
        "/api/feed/posts",
        json={"title": "A family note", "body": "Hello everyone."},
        headers=auth(david_token),
    )
    assert post.status_code == 201, post.text
    post_id = post.json()["id"]
    assert post.json()["author_name"] == "David"

    comment = client.post(
        f"/api/feed/posts/{post_id}/comments",
        json={"body": "Lovely to hear from you."},
        headers=admin,
    )
    assert comment.status_code == 201, comment.text
    assert comment.json()["author_name"] == "Moses"

    story = client.post(
        "/api/stories",
        json={"caption": "A quick family moment."},
        headers=auth(david_token),
    )
    assert story.status_code == 201, story.text
    assert story.json()["author_name"] == "David"

    # Moses sees his sister's son as "nephew David" everywhere in the house.
    admin_feed = client.get("/api/feed/posts", headers=admin).json()["items"]
    admin_post = next(item for item in admin_feed if item["id"] == post_id)
    assert admin_post["author_name"] == "nephew David"
    assert admin_post["recent_comments"][0]["author_name"] == "Moses"

    admin_home = client.get("/api/feed/home", headers=admin).json()["items"]
    admin_home_post = next(item for item in admin_home if item["id"] == post_id)
    assert admin_home_post["author_name"] == "nephew David"

    admin_stories = client.get("/api/stories", headers=admin).json()["items"]
    assert next(item for item in admin_stories if item["id"] == story.json()["id"])[
        "author_name"
    ] == "nephew David"

    admin_comments = client.get(
        f"/api/feed/posts/{post_id}/comments", headers=admin
    ).json()
    assert admin_comments[0]["author_name"] == "Moses"

    # David sees Moses as his uncle, including in his own post's comments.
    david_feed = client.get("/api/feed/posts", headers=auth(david_token)).json()["items"]
    david_post = next(item for item in david_feed if item["id"] == post_id)
    assert david_post["author_name"] == "David"
    assert david_post["recent_comments"][0]["author_name"] == "maternal uncle Moses"

    david_comments = client.get(
        f"/api/feed/posts/{post_id}/comments", headers=auth(david_token)
    ).json()
    assert david_comments[0]["author_name"] == "maternal uncle Moses"
