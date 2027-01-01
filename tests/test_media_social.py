"""Photo uploads, family-post likes and comments, and narrative invitations."""

from __future__ import annotations

import io
from urllib.parse import urlparse

from PIL import Image
from sqlalchemy import select

from app.models import FamilyNode, MediaAsset, MediaBlob
from tests.utils import (
    admin_headers,
    auth,
    claim_invite,
    create_member,
    find_node,
    get_tree,
)


def image_bytes(color=(150, 80, 40), size=(420, 300)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="PNG")
    return buffer.getvalue()


def upload_photo(client, headers, purpose: str = "post") -> dict:
    response = client.post(
        f"/api/media/upload?purpose={purpose}",
        files={"file": ("memory.png", image_bytes(), "image/png")},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_photo_upload_attachment_signed_delivery_likes_and_comments(client, session_factory):
    admin = admin_headers(client)
    media = upload_photo(client, admin)
    # No-crop uploads preserve the original aspect ratio (and never upscale).
    assert media["width"] == 420
    assert media["height"] == 300
    assert media["content_type"] == "image/webp"

    path = urlparse(media["url"]).path
    served = client.get(media["url"])
    assert served.status_code == 200
    assert served.headers["content-type"] == "image/webp"
    assert len(served.content) > 100
    tampered = media["url"].rsplit("sig=", 1)[0] + "sig=deadbeef"
    assert client.get(tampered).status_code == 403

    created = client.post(
        "/api/feed/posts",
        json={
            "title": "A photograph from the kitchen",
            "body": "The light was exactly how I remembered it.",
            "category": "memory",
            "media_ids": [media["id"]],
        },
        headers=auth(admin),
    )
    assert created.status_code == 201, created.text
    post = created.json()
    assert len(post["media"]) == 1
    assert post["media"][0]["id"] == media["id"]
    post_id = post["id"]

    reacted = client.post(f"/api/feed/posts/{post_id}/react", headers=auth(admin))
    assert reacted.status_code == 200, reacted.text
    assert reacted.json() == {"reacted": True, "reactions": 1}
    unreacted = client.post(f"/api/feed/posts/{post_id}/react", headers=auth(admin))
    assert unreacted.json() == {"reacted": False, "reactions": 0}

    comment = client.post(
        f"/api/feed/posts/{post_id}/comments",
        json={"body": "I can smell the Sunday rice from here."},
        headers=auth(admin),
    )
    assert comment.status_code == 201, comment.text
    assert comment.json()["author_name"] == "Moses"

    client.post(f"/api/feed/posts/{post_id}/react", headers=auth(admin))
    feed = client.get("/api/feed/posts", headers=auth(admin)).json()
    matching = next(item for item in feed["items"] if item["id"] == post_id)
    assert matching["reactions"] == 1
    assert matching["viewer_reacted"] is True
    assert matching["comments_count"] == 1
    assert matching["recent_comments"][0]["body"].startswith("I can smell")
    assert len(matching["media"]) == 1

    comments = client.get(
        f"/api/feed/posts/{post_id}/comments", headers=auth(admin)
    ).json()
    assert len(comments) == 1

    deleted = client.delete(f"/api/feed/posts/{post_id}", headers=auth(admin))
    assert deleted.status_code == 200
    with session_factory() as db:
        assert db.scalar(select(MediaAsset).where(MediaAsset.post_id == post_id)) is None
    assert client.get(media["url"]).status_code == 404


def test_database_media_storage_serves_and_deletes_blobs_without_files(
    client, session_factory, monkeypatch
):
    import app.media_service as media_service

    monkeypatch.setattr(media_service.settings, "media_storage", "database")
    admin = admin_headers(client)
    root = media_service.UPLOAD_ROOT
    files_before = {p for p in root.rglob("*") if p.is_file()} if root.exists() else set()

    media = upload_photo(client, admin)
    assert media["content_type"] == "image/webp"
    full = client.get(media["url"])
    thumb = client.get(media["thumbnail_url"])
    assert full.status_code == 200
    assert thumb.status_code == 200
    assert full.headers["content-type"] == "image/webp"
    assert full.headers["x-content-type-options"] == "nosniff"
    assert full.content[:4] == b"RIFF"
    assert thumb.content[:4] == b"RIFF"
    assert len(full.content) > 100
    assert len(thumb.content) > 100

    files_after = {p for p in root.rglob("*") if p.is_file()} if root.exists() else set()
    assert files_after == files_before
    with session_factory() as db:
        blob = db.get(MediaBlob, media["id"])
        assert blob is not None
        assert blob.full_data == full.content
        assert blob.thumb_data == thumb.content

    created = client.post(
        "/api/feed/posts",
        json={
            "title": "Stored safely in the cloud database",
            "body": "This survives an ephemeral Render restart.",
            "category": "memory",
            "media_ids": [media["id"]],
        },
        headers=auth(admin),
    )
    assert created.status_code == 201, created.text
    post_id = created.json()["id"]
    deleted = client.delete(f"/api/feed/posts/{post_id}", headers=auth(admin))
    assert deleted.status_code == 200
    with session_factory() as db:
        assert db.get(MediaBlob, media["id"]) is None
    assert client.get(media["url"]).status_code == 404


def test_profile_photos_are_square_and_members_or_admins_can_attach_them(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice = find_node(tree, "Alice")
    joseph = find_node(tree, "Joseph", generation=0)

    # Admin uploads on Alice's behalf.
    profile = upload_photo(client, admin, purpose="profile")
    assert profile["width"] == profile["height"] == 640
    attached = client.post(
        f"/api/tree/nodes/{alice['id']}/photo",
        json={"asset_id": profile["id"]},
        headers=admin,
    )
    assert attached.status_code == 200, attached.text
    attached_node = attached.json()["node"]
    assert attached_node["photo_thumb_url"]
    assert client.get(attached_node["photo_thumb_url"]).status_code == 200
    refreshed = get_tree(client, admin)
    assert find_node(refreshed, "Alice")["photo_thumb_url"]

    # A feed photograph (no-crop) cannot be attached as a profile photo.
    post_photo = upload_photo(client, admin, purpose="post")
    wrong_purpose = client.post(
        f"/api/tree/nodes/{alice['id']}/photo",
        json={"asset_id": post_photo["id"]},
        headers=admin,
    )
    assert wrong_purpose.status_code == 422

    # A member can upload and attach their own profile photo.
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.photo@example.com"
    )
    own_photo = upload_photo(client, auth(alice_token), purpose="profile")
    own_attach = client.post(
        f"/api/tree/nodes/{alice['id']}/photo",
        json={"asset_id": own_photo["id"]},
        headers=auth(alice_token),
    )
    assert own_attach.status_code == 200, own_attach.text
    assert own_attach.json()["node"]["photo_thumb_url"]

    # A member cannot change someone else's photograph.
    outsider_photo = upload_photo(client, auth(alice_token), purpose="profile")
    denied = client.post(
        f"/api/tree/nodes/{joseph['id']}/photo",
        json={"asset_id": outsider_photo["id"]},
        headers=auth(alice_token),
    )
    assert denied.status_code == 403


def test_tree_profile_photo_can_be_set_by_admin_only(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)

    crest = client.post(
        "/api/media/upload?purpose=tree",
        files={"file": ("crest.png", image_bytes((120, 90, 40), (320, 320)), "image/png")},
        headers=auth(admin),
    )
    assert crest.status_code == 201, crest.text
    crest_body = crest.json()
    assert crest_body["width"] == crest_body["height"] == 640

    attached = client.post(
        "/api/tree/photo", json={"asset_id": crest_body["id"]}, headers=admin
    )
    assert attached.status_code == 200, attached.text
    assert attached.json()["photo_thumb_url"]

    # A feed photograph (purpose "post") cannot be used as the house picture.
    post_asset = upload_photo(client, admin)
    wrong = client.post(
        "/api/tree/photo", json={"asset_id": post_asset["id"]}, headers=admin
    )
    assert wrong.status_code == 422

    # A member cannot change the house picture.
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.house@example.com"
    )
    denied = client.post(
        "/api/tree/photo", json={"asset_id": crest_body["id"]}, headers=auth(alice_token)
    )
    assert denied.status_code == 403


def test_photo_upload_rejects_non_images_and_explorers(client, public_atlas):
    admin = admin_headers(client)
    bad = client.post(
        "/api/media/upload",
        files={"file": ("notes.txt", b"not an image", "text/plain")},
        headers=auth(admin),
    )
    assert bad.status_code == 422

    explorer = client.post(
        "/api/auth/signup",
        json={
            "full_name": "Photo Seeker",
            "email": "photo.seeker@example.com",
            "password": "Explorer#2024",
        },
    ).json()
    denied = client.post(
        "/api/media/upload",
        files={"file": ("memory.png", image_bytes(), "image/png")},
        headers=auth(explorer["access_token"]),
    )
    assert denied.status_code == 403


def test_narrative_invitation_creates_a_placed_family_node_and_preview(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    blessing = find_node(tree, "Blessing")
    invite = client.post(
        "/api/verification/invites",
        json={
            "new_place_parent_id": blessing["id"],
            "new_place_name": "Naomi",
            "new_place_gender": "female",
            "invited_relationship": "Second daughter of Blessing",
            "invitation_story": (
                "Blessing asked that Naomi's place be kept beside her sisters. "
                "She was born in the rainy season and named for her grandmother's "
                "favourite psalm."
            ),
            "kinship_challenge_question": "What is Naomi's mother called?",
            "kinship_challenge_answer": "Blessing",
            "expires_hours": 48,
        },
        headers=auth(admin),
    )
    assert invite.status_code == 201, invite.text
    body = invite.json()
    assert body["family_node"]["full_name"] == "Naomi"
    assert body["invited_relationship"] == "Second daughter of Blessing"
    assert body["invitation_story"].startswith("Blessing asked")

    preview = client.get(f"/api/public/invites/{body['token']}")
    assert preview.status_code == 200, preview.text
    preview_body = preview.json()
    assert preview_body["parent_name"] == "Blessing"
    assert preview_body["prepared_by_name"] == "Moses"
    assert preview_body["invited_relationship"] == "Second daughter of Blessing"
    assert preview_body["invitation_story"].startswith("Blessing asked")

    claimed = claim_invite(
        client,
        body["token"],
        email="naomi@example.com",
        full_name="Naomi",
        answer="blessing",
    )
    assert claimed.status_code == 201, claimed.text
    assert claimed.json()["user"]["family_node_id"] == body["family_node"]["id"]

    refreshed = get_tree(client, claimed.json()["access_token"])
    naomi = find_node(refreshed, "Naomi")
    assert naomi["parent_node_id"] == blessing["id"]
    assert naomi["generation"] == 2
    assert naomi["claimed"] is True
    assert naomi["notes"].startswith("Blessing asked")


def test_member_can_reserve_a_place_only_inside_their_own_branch(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.invite@example.com"
    )
    alice = find_node(tree, "Alice")
    joseph = find_node(tree, "Joseph", generation=0)

    allowed = client.post(
        "/api/verification/invites",
        json={
            "new_place_parent_id": alice["id"],
            "new_place_name": "Auntie Grace",
            "new_place_gender": "female",
            "invited_relationship": "Alice's younger sister",
            "invitation_story": "A place kept beside Shalva.",
        },
        headers=auth(alice_token),
    )
    assert allowed.status_code == 201, allowed.text
    assert allowed.json()["family_node"]["full_name"] == "Auntie Grace"

    forbidden = client.post(
        "/api/verification/invites",
        json={
            "new_place_parent_id": joseph["id"],
            "new_place_name": "Outsider",
            "invited_relationship": "Unknown",
        },
        headers=auth(alice_token),
    )
    assert forbidden.status_code == 403
