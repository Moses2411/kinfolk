"""Audit trail helpers."""

from __future__ import annotations

import json
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.models import AuditLog, User


def record_audit(
    db: Session,
    action: str,
    *,
    actor: User | None = None,
    tree_id: int | None = None,
    target_type: str | None = None,
    target_id: str | int | None = None,
    detail: dict[str, Any] | None = None,
    request: Request | None = None,
) -> AuditLog:
    """Queue an audit entry.  The caller owns the transaction/commit."""

    log = AuditLog(
        tree_id=tree_id,
        actor_user_id=actor.id if actor else None,
        action=action,
        target_type=target_type,
        target_id=str(target_id) if target_id is not None else None,
        detail=json.dumps(detail, default=str) if detail else None,
        ip_address=(request.client.host if request and request.client else None),
    )
    db.add(log)
    return log
