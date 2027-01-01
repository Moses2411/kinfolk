"""Media upload and signed image delivery."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.auth import require_verified_member
from app.config import get_settings
from app.database import get_db
from app.media_service import (
    MediaError,
    load_asset_bytes,
    media_read,
    resolve_asset_path,
    save_image,
    verify_media_signature,
)
from app.models import MediaAsset, User
from app.schemas import MediaRead

router = APIRouter(prefix="/api/media", tags=["media"])
DbSession = Annotated[Session, Depends(get_db)]
Member = Annotated[User, Depends(require_verified_member)]
settings = get_settings()


@router.post("/upload", response_model=MediaRead, status_code=status.HTTP_201_CREATED)
async def upload_photo(
    file: Annotated[UploadFile, File(description="A JPEG, PNG or WebP photograph")],
    user: Member,
    db: DbSession,
    purpose: Literal["post", "profile", "tree", "story"] = "post",
) -> MediaRead:
    max_bytes = settings.media_max_upload_mb * 1024 * 1024
    data = await file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Photographs must be smaller than {settings.media_max_upload_mb} MB.",
        )
    try:
        asset = save_image(
            db,
            data=data,
            original_name=file.filename or "photograph",
            content_type=file.content_type or "",
            uploader=user,
            purpose=purpose,
        )
        db.commit()
    except MediaError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    db.refresh(asset)
    return media_read(asset)


@router.get("/{asset_id}", include_in_schema=False)
def serve_photo(
    asset_id: int,
    db: DbSession,
    size: Literal["full", "thumb"] = "full",
    exp: int = Query(...),
    sig: str = Query(...),
) -> Response:
    if not verify_media_signature(asset_id, size, exp, sig):
        raise HTTPException(status_code=403, detail="This photograph link has expired.")
    asset = db.get(MediaAsset, asset_id)
    if asset is None:
        raise HTTPException(status_code=404, detail="Photograph not found.")
    headers = {
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
    }
    stored = load_asset_bytes(db, asset, size)
    if stored is not None:
        return Response(content=stored, media_type=asset.content_type, headers=headers)
    try:
        path = resolve_asset_path(asset, size)
    except MediaError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Photograph not found.")
    return FileResponse(path, media_type=asset.content_type, headers=headers)
