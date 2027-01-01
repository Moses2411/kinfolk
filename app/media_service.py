"""Secure local media storage for family photographs.

Images are decoded and re-encoded with Pillow, which strips EXIF metadata and
prevents polyglot/script uploads.  Files are served through short-lived signed
URLs so a private family photograph is never exposed as a permanent public
static asset.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from datetime import timedelta
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import MediaAsset, MediaBlob, User
from app.schemas import MediaRead
from app.timeutils import utcnow

settings = get_settings()
UPLOAD_ROOT = Path(settings.upload_dir).resolve()
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_PURPOSES = {"post", "profile", "tree", "story"}
# Post photographs are never cropped: the whole image is preserved, scaled to
# fit within a generous box while keeping its natural aspect ratio. The feed
# renders the full frame over a blurred backdrop so nothing is ever lost.
POST_MAX_EDGE = 1600
POST_THUMB_MAX_EDGE = 800
# Member profile photographs are square medallions.
PROFILE_SIZE = (640, 640)
PROFILE_THUMB_SIZE = (200, 200)


class MediaError(ValueError):
    """A safe, user-facing media validation error."""


def ensure_upload_root() -> Path:
    if settings.media_storage == "filesystem":
        UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
    return UPLOAD_ROOT


def _signing_key() -> bytes:
    """Dedicated media signing key, derived from the JWT secret when unset."""

    if settings.media_signing_key:
        return settings.media_signing_key.encode("utf-8")
    return hmac.new(
        settings.jwt_secret_key.encode("utf-8"), b"kinfolk-media-urls", hashlib.sha256
    ).digest()


def _signature(asset_id: int, size: str, expires: int) -> str:
    message = f"{asset_id}:{size}:{expires}".encode("utf-8")
    return hmac.new(_signing_key(), message, hashlib.sha256).hexdigest()


def signed_media_url(asset: MediaAsset, size: str = "full") -> str:
    expires = int(time.time()) + settings.media_url_expire_minutes * 60
    signature = _signature(asset.id, size, expires)
    return f"/api/media/{asset.id}?size={size}&exp={expires}&sig={signature}"


def verify_media_signature(asset_id: int, size: str, expires: int, signature: str) -> bool:
    if expires < int(time.time()):
        return False
    expected = _signature(asset_id, size, expires)
    return hmac.compare_digest(expected, signature)


def media_read(asset: MediaAsset) -> MediaRead:
    return MediaRead(
        id=asset.id,
        url=signed_media_url(asset, "full"),
        thumbnail_url=signed_media_url(asset, "thumb"),
        width=asset.width,
        height=asset.height,
        content_type=asset.content_type,
        original_name=asset.original_name,
    )


def resolve_asset_path(asset: MediaAsset, size: str) -> Path:
    relative = asset.thumbnail_filename if size == "thumb" else asset.filename
    path = (UPLOAD_ROOT / relative).resolve()
    if not path.is_relative_to(UPLOAD_ROOT):
        raise MediaError("Invalid media path.")
    return path


def load_asset_bytes(db: Session, asset: MediaAsset, size: str) -> bytes | None:
    """Return database-stored WebP bytes when the asset uses database storage."""

    blob = db.get(MediaBlob, asset.id)
    if blob is None:
        return None
    return blob.thumb_data if size == "thumb" else blob.full_data


def save_image(
    db: Session,
    *,
    data: bytes,
    original_name: str,
    content_type: str,
    uploader: User,
    purpose: str = "post",
) -> MediaAsset:
    if purpose not in ALLOWED_PURPOSES:
        raise MediaError("Unknown photograph purpose.")
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise MediaError("Only JPEG, PNG and WebP photographs are supported.")
    max_bytes = settings.media_max_upload_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise MediaError(
            f"Photographs must be smaller than {settings.media_max_upload_mb} MB."
        )
    # Validate format and dimensions from the header *before* decoding pixels,
    # so a decompression bomb never gets decoded.
    Image.MAX_IMAGE_PIXELS = 40_000_000
    try:
        image = Image.open(BytesIO(data))
        if image.format not in ALLOWED_FORMATS:
            raise MediaError("Only JPEG, PNG and WebP photographs are supported.")
        if image.width < 40 or image.height < 40:
            raise MediaError("That photograph is too small.")
        if image.width * image.height > 40_000_000:
            raise MediaError("That photograph is too large in pixel dimensions.")
        image.load()
    except MediaError:
        raise
    except Exception as exc:  # pragma: no cover - Pillow raises many subclasses
        raise MediaError("That file could not be read as a photograph.") from exc

    image = ImageOps.exif_transpose(image)
    has_alpha = image.mode in {"RGBA", "LA"} or (
        image.mode == "P" and "transparency" in image.info
    )
    image = image.convert("RGBA" if has_alpha else "RGB")
    if purpose in ("profile", "tree"):
        # Avatars and house profile pictures stay square; centre-crop to a clean medallion.
        full = ImageOps.fit(
            image, PROFILE_SIZE, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5)
        )
        thumb = ImageOps.fit(
            image,
            PROFILE_THUMB_SIZE,
            method=Image.Resampling.LANCZOS,
            centering=(0.5, 0.5),
        )
    else:
        # Preserve the entire photograph (no cropping). Downscale to a
        # generous max edge, keeping the natural aspect ratio, and derive a
        # smaller thumbnail from the result.
        full = image.copy()
        full.thumbnail((POST_MAX_EDGE, POST_MAX_EDGE), Image.Resampling.LANCZOS)
        thumb = full.copy()
        thumb.thumbnail((POST_THUMB_MAX_EDGE, POST_THUMB_MAX_EDGE), Image.Resampling.LANCZOS)

    now = utcnow()
    stem = secrets.token_hex(18)
    save_kwargs = {"format": "WEBP", "quality": 86, "method": 6}
    clean_name = Path(original_name or "photograph").name[:255]

    if settings.media_storage == "database":
        full_buffer = BytesIO()
        thumb_buffer = BytesIO()
        try:
            full.save(full_buffer, **save_kwargs)
            thumb.save(thumb_buffer, **save_kwargs)
        except Exception as exc:
            raise MediaError("The photograph could not be stored.") from exc
        full_bytes = full_buffer.getvalue()
        asset = MediaAsset(
            uploader_user_id=uploader.id,
            uploader=uploader,
            purpose=purpose,
            filename=f"database/{stem}.webp",
            thumbnail_filename=f"database/{stem}_thumb.webp",
            original_name=clean_name,
            content_type="image/webp",
            size_bytes=len(full_bytes),
            width=full.width,
            height=full.height,
            blob=MediaBlob(
                full_data=full_bytes,
                thumb_data=thumb_buffer.getvalue(),
            ),
        )
        db.add(asset)
        db.flush()
        return asset

    directory = ensure_upload_root() / f"{now.year:04d}" / f"{now.month:02d}"
    directory.mkdir(parents=True, exist_ok=True)
    full_path = directory / f"{stem}.webp"
    thumb_path = directory / f"{stem}_thumb.webp"
    try:
        full.save(full_path, **save_kwargs)
        thumb.save(thumb_path, **save_kwargs)
    except Exception as exc:
        full_path.unlink(missing_ok=True)
        thumb_path.unlink(missing_ok=True)
        raise MediaError("The photograph could not be stored.") from exc

    asset = MediaAsset(
        uploader_user_id=uploader.id,
        uploader=uploader,
        purpose=purpose,
        filename=str(full_path.relative_to(UPLOAD_ROOT)).replace("\\", "/"),
        thumbnail_filename=str(thumb_path.relative_to(UPLOAD_ROOT)).replace("\\", "/"),
        original_name=clean_name,
        content_type="image/webp",
        size_bytes=full_path.stat().st_size,
        width=full.width,
        height=full.height,
    )
    db.add(asset)
    db.flush()
    return asset


def delete_asset_files(asset: MediaAsset) -> None:
    for path in (UPLOAD_ROOT / asset.filename, UPLOAD_ROOT / asset.thumbnail_filename):
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass
