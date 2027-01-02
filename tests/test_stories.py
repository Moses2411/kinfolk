"""24-hour family stories: lifecycle, house scoping and validation."""

from __future__ import annotations

import io
from datetime import datetime, timedelta

from PIL import Image
from sqlalchemy import select

from app.models import FamilyStory, MediaAsset
from app.timeutils import as_utc, utcnow
from tests.utils import (
    admin_headers,
    auth,
    create_member,
    get_tree,
)


def image_bytes(color=(44, 110, 82), size=(420, 300)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="PNG")
    return buffer.getvalue()


def upload_story_photo(client, headers) -> dict:
    response = client.post(
        "/api/media/upload?purpose=story",
        files={"file": ("moment.png", image_bytes(), "image/png")},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_story_photo_caption_house_visibility_and_deletion(client, session_factory):
    admin = admin_headers(client)
    media = upload_story_photo(client, admin)

    created = client.post(
        "/api/stories",
        json={"caption": "Rain on the veranda tonight.", "media_id": media["id"]},
        headers=admin,
    )
    assert created.status_code == 201, created.text
    story = created.json()
    assert story["tree_id"] == get_tree(client, admin)["tree_id"]
    assert story["caption"] == "Rain on the veranda tonight."
    assert story["media"]["id"] == media["id"]
    assert story["is_mine"] is True
    assert story["can_delete"] is True
    lifespan = as_utc(
        datetime.fromisoformat(story["expires_at"].replace("Z", "+00:00"))
    ) - as_utc(datetime.fromisoformat(story["created_at"].replace("Z", "+00:00")))
    assert lifespan == timedelta(hours=24)

    # The uploaded image is immediately served through a signed URL.
    assert client.get(media["url"]).status_code == 200

    # Another member of the same house sees it, but cannot delete it.
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.story@example.com"
    )
    listing = client.get("/api/stories", headers=auth(alice_token))
    assert listing.status_code == 200, listing.text
    item = next(entry for entry in listing.json()["items"] if entry["id"] == story["id"])
    assert item["author_name"] == "brother Moses"
    assert item["is_mine"] is False
    assert item["can_delete"] is False
    denied = client.delete(f"/api/stories/{story['id']}", headers=auth(alice_token))
    assert denied.status_code == 403

    # Text-only stories are allowed. A house keeper can moderate any story.
    text_story = client.post(
        "/api/stories", json={"caption": "Text-only moment."}, headers=auth(alice_token)
    )
    assert text_story.status_code == 201, text_story.text
    assert text_story.json()["media"] is None
    moderated = client.delete(
        f"/api/stories/{text_story.json()['id']}", headers=admin
    )
    assert moderated.status_code == 200, moderated.text

    # The author can remove their own story; its photo is deleted with it.
    deleted = client.delete(f"/api/stories/{story['id']}", headers=admin)
    assert deleted.status_code == 200, deleted.text
    assert client.get("/api/stories", headers=admin).json()["items"] == []
    assert client.get(media["url"]).status_code == 404
    with session_factory() as db:
        assert db.get(FamilyStory, story["id"]) is None
        assert db.get(MediaAsset, media["id"]) is None


def test_story_validation_and_upload_ownership(client):
    admin = admin_headers(client)
    blank = client.post("/api/stories", json={"caption": "   "}, headers=admin)
    assert blank.status_code == 422
    too_long = client.post(
        "/api/stories", json={"caption": "x" * 281}, headers=admin
    )
    assert too_long.status_code == 422

    # Feed uploads cannot be smuggled into stories.
    post_media = client.post(
        "/api/media/upload?purpose=post",
        files={"file": ("post.png", image_bytes(), "image/png")},
        headers=admin,
    ).json()
    wrong_purpose = client.post(
        "/api/stories", json={"media_id": post_media["id"]}, headers=admin
    )
    assert wrong_purpose.status_code == 422

    # A story photo belongs to its uploader and can only be attached once.
    owned = upload_story_photo(client, admin)
    reused_asset = client.post(
        "/api/stories", json={"caption": "First use.", "media_id": owned["id"]}, headers=admin
    )
    assert reused_asset.status_code == 201, reused_asset.text
    again = client.post(
        "/api/stories", json={"caption": "Second use.", "media_id": owned["id"]}, headers=admin
    )
    assert again.status_code == 422

    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.storyowner@example.com"
    )
    not_owner = client.post(
        "/api/stories", json={"caption": "Not mine.", "media_id": owned["id"]}, headers=auth(alice_token)
    )
    assert not_owner.status_code == 422

    # Explorers without a house membership cannot read or post stories.
    explorer = client.post(
        "/api/auth/signup",
        json={
            "full_name": "Story Seeker",
            "email": "story.seeker@example.com",
            "password": "Explorer#2024",
        },
    )
    assert explorer.status_code == 201
    explorer_token = explorer.json()["access_token"]
    assert client.get("/api/stories", headers=auth(explorer_token)).status_code == 403
    assert (
        client.post(
            "/api/stories", json={"caption": "No house."}, headers=auth(explorer_token)
        ).status_code
        == 403
    )


def test_expired_story_and_photo_are_purged_on_read(client, session_factory):
    admin = admin_headers(client)
    media = upload_story_photo(client, admin)
    story = client.post(
        "/api/stories",
        json={"caption": "Gone tomorrow.", "media_id": media["id"]},
        headers=admin,
    ).json()

    with session_factory() as db:
        row = db.get(FamilyStory, story["id"])
        assert row is not None
        row.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()

    listing = client.get("/api/stories", headers=admin)
    assert listing.status_code == 200
    assert listing.json()["items"] == []
    with session_factory() as db:
        assert db.get(FamilyStory, story["id"]) is None
        assert db.scalar(select(MediaAsset).where(MediaAsset.id == media["id"])) is None
    assert client.get(media["url"]).status_code == 404


def test_stories_are_scoped_to_the_active_house(client):
    admin = admin_headers(client)
    primary_story = client.post(
        "/api/stories", json={"caption": "Only for my house."}, headers=admin
    )
    assert primary_story.status_code == 201, primary_story.text

    signup = client.post(
        "/api/auth/signup",
        json={
            "full_name": "Avery Stone",
            "email": "avery.story@example.com",
            "password": "Explorer#2024",
        },
    )
    assert signup.status_code == 201, signup.text
    founder_token = signup.json()["access_token"]
    founded = client.post(
        "/api/discover/families",
        json={
            "name": "The Stone House",
            "hometown": "Lagos, Nigeria",
            "root_name": "Avery Stone",
            "partner_name": "Avery Partner",
            "cover_theme": "tide",
        },
        headers=auth(founder_token),
    )
    assert founded.status_code == 201, founded.text

    # The founder's own house sees no stories from the primary house.
    other_house = {**auth(founder_token), "X-House": "the-stone-house"}
    assert client.get("/api/stories", headers=other_house).json()["items"] == []
    hidden = client.delete(
        f"/api/stories/{primary_story.json()['id']}", headers=other_house
    )
    assert hidden.status_code == 404

    # Switching a primary-house member to a house they do not belong to fails.
    wrong_house = {**admin, "X-House": "the-stone-house"}
    assert client.get("/api/stories", headers=wrong_house).status_code == 403
