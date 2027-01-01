"""Platform moderation: review reports on public stories and comments.

Moderators are accounts flagged ``is_platform_admin``. A report can be
dismissed, or actioned: stories are withdrawn from public view (set private),
comments are hidden everywhere while staying in the database for audit.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.audit import record_audit
from app.auth import PlatformAdmin
from app.database import get_db
from app.models import (
    CommentReport,
    FamilyPost,
    PostReport,
    PostVisibility,
    StoryComment,
)
from app.schemas import (
    ModerationActionRequest,
    ModerationActionResponse,
    ModerationListResponse,
    ModerationReportRead,
)
from app.timeutils import as_utc, utcnow

router = APIRouter(prefix="/api/moderation", tags=["moderation"])
DbSession = Annotated[Session, Depends(get_db)]

StatusFilter = Literal["open", "dismissed", "actioned", "all"]
ReportKind = Literal["post", "comment"]


def _post_report_payload(report: PostReport) -> ModerationReportRead:
    post = report.post
    return ModerationReportRead(
        id=report.id,
        kind="post",
        target_id=report.post_id,
        reason=report.reason,
        status=report.status,  # type: ignore[arg-type]
        action_taken=report.action_taken,
        resolution_note=report.resolution_note,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        resolved_by_name=report.resolved_by.full_name if report.resolved_by else None,
        reporter_name=report.reporter.full_name if report.reporter else "Unknown",
        reporter_email=report.reporter.email if report.reporter else "",
        post_id=post.id if post else None,
        post_title=post.title if post else None,
        tree_name=post.tree.name if post and post.tree else None,
        tree_slug=post.tree.slug if post and post.tree else None,
        excerpt=post.body[:320] if post else None,
        author_name=post.author.full_name if post and post.author else None,
        content_visible=bool(post and post.visibility == PostVisibility.PUBLIC),
    )


def _comment_report_payload(report: CommentReport) -> ModerationReportRead:
    comment = report.comment
    post = comment.post if comment else None
    return ModerationReportRead(
        id=report.id,
        kind="comment",
        target_id=report.comment_id,
        reason=report.reason,
        status=report.status,  # type: ignore[arg-type]
        action_taken=report.action_taken,
        resolution_note=report.resolution_note,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        resolved_by_name=report.resolved_by.full_name if report.resolved_by else None,
        reporter_name=report.reporter.full_name if report.reporter else "Unknown",
        reporter_email=report.reporter.email if report.reporter else "",
        post_id=post.id if post else None,
        post_title=post.title if post else None,
        tree_name=post.tree.name if post and post.tree else None,
        tree_slug=post.tree.slug if post and post.tree else None,
        excerpt=comment.body[:320] if comment else None,
        author_name=comment.user.full_name if comment and comment.user else None,
        content_visible=bool(
            comment
            and not comment.is_hidden
            and post is not None
            and post.visibility == PostVisibility.PUBLIC
        ),
    )


def _open_count(db: Session, model: type[PostReport] | type[CommentReport]) -> int:
    return int(
        db.scalar(
            select(func.count(model.id)).where(model.status == "open")
        )
        or 0
    )


@router.get("/reports", response_model=ModerationListResponse)
def list_reports(
    admin: PlatformAdmin,
    db: DbSession,
    status_filter: StatusFilter = Query(default="open", alias="status"),
    limit: int = Query(default=100, ge=1, le=200),
) -> ModerationListResponse:
    post_stmt = select(PostReport).options(
        joinedload(PostReport.post).joinedload(FamilyPost.tree),
        joinedload(PostReport.post).joinedload(FamilyPost.author),
    )
    comment_stmt = select(CommentReport).options(
        joinedload(CommentReport.comment).joinedload(StoryComment.post),
        joinedload(CommentReport.comment).joinedload(StoryComment.user),
    )
    if status_filter != "all":
        post_stmt = post_stmt.where(PostReport.status == status_filter)
        comment_stmt = comment_stmt.where(CommentReport.status == status_filter)

    items: list[ModerationReportRead] = []
    for report in db.scalars(
        post_stmt.order_by(PostReport.created_at.desc(), PostReport.id.desc()).limit(limit)
    ).all():
        items.append(_post_report_payload(report))
    for report in db.scalars(
        comment_stmt.order_by(
            CommentReport.created_at.desc(), CommentReport.id.desc()
        ).limit(limit)
    ).all():
        items.append(_comment_report_payload(report))
    items.sort(key=lambda item: as_utc(item.created_at), reverse=True)
    return ModerationListResponse(
        items=items[:limit],
        open_count=_open_count(db, PostReport) + _open_count(db, CommentReport),
    )


@router.post(
    "/reports/{kind}/{report_id}/resolve", response_model=ModerationActionResponse
)
def resolve_report(
    kind: ReportKind,
    report_id: int,
    payload: ModerationActionRequest,
    request: Request,
    admin: PlatformAdmin,
    db: DbSession,
) -> ModerationActionResponse:
    now = utcnow()
    note = (payload.note or "").strip() or None

    if kind == "post":
        report = db.get(PostReport, report_id)
        if report is None:
            raise HTTPException(status_code=404, detail="Report not found.")
        if report.status != "open":
            raise HTTPException(status_code=409, detail="This report has already been resolved.")
        post = report.post
        if post is None:
            raise HTTPException(status_code=404, detail="The reported story no longer exists.")
        siblings = list(
            db.scalars(
                select(PostReport).where(
                    PostReport.post_id == post.id, PostReport.status == "open"
                )
            ).all()
        )
        if payload.action == "remove":
            post.visibility = PostVisibility.PRIVATE
            status_value, action_taken = "actioned", "made_private"
            message = "The story was removed from public view."
            audit_action = "moderation.content_removed"
        else:
            status_value, action_taken = "dismissed", None
            message = "Report dismissed. The story stays public."
            audit_action = "moderation.report_dismissed"
        for item in siblings:
            item.status = status_value
            item.action_taken = action_taken
            item.resolution_note = note
            item.resolved_by_user_id = admin.id
            item.resolved_at = now
        record_audit(
            db,
            audit_action,
            actor=admin,
            tree_id=post.tree_id,
            target_type="family_post",
            target_id=post.id,
            detail={
                "report_id": report.id,
                "kind": "post",
                "action": payload.action,
                "note": note,
            },
            request=request,
        )
        db.commit()
        db.refresh(report)
        return ModerationActionResponse(report=_post_report_payload(report), message=message)

    report = db.get(CommentReport, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    if report.status != "open":
        raise HTTPException(status_code=409, detail="This report has already been resolved.")
    comment = report.comment
    if comment is None:
        raise HTTPException(status_code=404, detail="The reported comment no longer exists.")
    siblings = list(
        db.scalars(
            select(CommentReport).where(
                CommentReport.comment_id == comment.id, CommentReport.status == "open"
            )
        ).all()
    )
    if payload.action == "remove":
        comment.is_hidden = True
        comment.hidden_at = now
        status_value, action_taken = "actioned", "hidden"
        message = "The comment was hidden from public view."
        audit_action = "moderation.content_removed"
    else:
        status_value, action_taken = "dismissed", None
        message = "Report dismissed. The comment stays visible."
        audit_action = "moderation.report_dismissed"
    for item in siblings:
        item.status = status_value
        item.action_taken = action_taken
        item.resolution_note = note
        item.resolved_by_user_id = admin.id
        item.resolved_at = now
    record_audit(
        db,
        audit_action,
        actor=admin,
        tree_id=comment.post.tree_id if comment.post else None,
        target_type="story_comment",
        target_id=comment.id,
        detail={
            "report_id": report.id,
            "kind": "comment",
            "action": payload.action,
            "note": note,
        },
        request=request,
    )
    db.commit()
    db.refresh(report)
    return ModerationActionResponse(report=_comment_report_payload(report), message=message)
