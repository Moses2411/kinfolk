"""Kinship invites, the vouch lobby and the two-person approval engine."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.audit import record_audit
from app.auth import (
    HouseAdmin,
    HouseMember,
    hash_invite_token,
    hash_kinship_answer,
)
from app.config import get_settings
from app.database import get_db
from app.email_service import build_public_url
from app.graph import (
    branch_scope_for_node,
    can_invite_node,
    descendant_ids,
    visible_node_ids,
)
from app.membership import add_membership, membership_for_tree
from app.models import (
    FamilyMembership,
    FamilyNode,
    InviteToken,
    UserRole,
    UserStatus,
    VouchApproval,
    VouchRequest,
    VouchStatus,
)
from app.presenters import (
    invite_created_payload,
    invite_payload,
    vouch_request_payload,
)
from app.schemas import (
    InviteCreate,
    InviteCreated,
    InviteRead,
    VouchActionResponse,
    VouchCreate,
    VouchRequestRead,
)
from app.timeutils import utcnow

router = APIRouter(prefix="/api/verification", tags=["verification"])
DbSession = Annotated[Session, Depends(get_db)]

settings = get_settings()


def _load_nodes(db: Session, tree_id: int) -> list[FamilyNode]:
    return list(db.scalars(select(FamilyNode).where(FamilyNode.tree_id == tree_id)).all())


@router.post(
    "/invites", response_model=InviteCreated, status_code=status.HTTP_201_CREATED
)
def create_invite(
    payload: InviteCreate,
    request: Request,
    house: HouseMember,
    db: DbSession,
) -> InviteCreated:
    user = house.user
    membership = house.membership
    tree_id = house.tree.id
    nodes = _load_nodes(db, tree_id)
    if membership.role != UserRole.TREE_ADMIN and membership.access_branch_id is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Branch-scoped members cannot issue full-house invitations. "
                "Ask a house keeper to invite this person."
            ),
        )
    new_place = payload.new_place_parent_id is not None
    if new_place:
        parent = db.get(FamilyNode, payload.new_place_parent_id)
        if parent is None or parent.tree_id != tree_id:
            raise HTTPException(status_code=404, detail="That parent place was not found.")
        allowed = membership.role == UserRole.TREE_ADMIN or (
            parent.id == membership.node_id
            or parent.id in descendant_ids(nodes, membership.node_id)
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only place a new person beneath a node in your own branch.",
            )
        siblings = list(
            db.scalars(
                select(FamilyNode).where(FamilyNode.parent_node_id == parent.id)
            ).all()
        )
        next_birth_order = (
            payload.new_place_birth_order
            if payload.new_place_birth_order is not None
            else max((item.birth_order for item in siblings), default=0) + 1
        )
        seniority = None
        if parent.generation == 1:
            ranks = list(
                db.scalars(
                    select(FamilyNode.seniority_rank).where(
                        FamilyNode.tree_id == tree_id,
                        FamilyNode.generation == 2,
                        FamilyNode.seniority_rank.is_not(None),
                    )
                ).all()
            )
            seniority = max([rank for rank in ranks if rank is not None], default=0) + 1
        twin_group = (
            f"twins-{secrets.token_hex(3)}" if payload.new_place_is_twin else None
        )
        node = FamilyNode(
            tree_id=tree_id,
            full_name=payload.new_place_name,
            gender=payload.new_place_gender,
            generation=parent.generation + 1,
            birth_order=next_birth_order,
            seniority_rank=seniority,
            is_twin=payload.new_place_is_twin,
            twin_group=twin_group,
            parent_node_id=parent.id,
            other_parent_node_id=parent.spouse_node_id,
            managed_by_parent_id=parent.id,
            spouse_name=payload.new_place_spouse_name,
            notes=payload.invitation_story,
        )
        db.add(node)
        db.flush()
    else:
        node = db.get(FamilyNode, payload.family_node_id)
        if node is None or node.tree_id != tree_id:
            raise HTTPException(status_code=404, detail="That family place was not found.")
        if node.claim_membership is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This family place is already claimed; choose an unclaimed node.",
            )
        if not can_invite_node(membership, node, nodes):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only invite people into your own branch.",
            )
    pending_claim = db.scalar(
        select(VouchRequest.id).where(
            VouchRequest.claimed_node_id == node.id,
            VouchRequest.status == VouchStatus.PENDING,
        )
    )
    if pending_claim is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Someone is already in the lobby for this family place. "
                "Resolve that request before issuing a link."
            ),
        )

    raw_token = secrets.token_urlsafe(32)
    hours = payload.expires_hours or settings.invite_expire_hours
    question = (payload.kinship_challenge_question or "").strip() or None
    answer_hash = (
        hash_kinship_answer(payload.kinship_challenge_answer)
        if payload.kinship_challenge_answer
        else None
    )
    invite = InviteToken(
        tree_id=tree_id,
        family_node_id=node.id,
        family_node=node,
        created_by_user_id=user.id,
        token_hash=hash_invite_token(raw_token),
        token_prefix=raw_token[:10],
        kinship_challenge_question=question,
        kinship_challenge_answer_hash=answer_hash,
        invitation_story=(payload.invitation_story or "").strip() or None,
        invited_relationship=(payload.invited_relationship or "").strip() or None,
        expires_at=utcnow() + timedelta(hours=hours),
    )
    db.add(invite)
    db.flush()
    record_audit(
        db,
        "invite.created",
        actor=user,
        tree_id=tree_id,
        target_type="family_node",
        target_id=node.id,
        detail={
            "invite_id": invite.id,
            "node": node.full_name,
            "challenge": bool(question),
            "expires_hours": hours,
            "new_place": new_place,
            "relationship": invite.invited_relationship,
            "has_story": bool(invite.invitation_story),
        },
        request=request,
    )
    db.commit()

    invite_url = build_public_url(request, f"/invite/{quote(raw_token, safe='')}")
    return invite_created_payload(invite, raw_token, invite_url)


@router.get("/invites", response_model=list[InviteRead])
def list_invites(house: HouseMember, db: DbSession) -> list[InviteRead]:
    tree_id = house.tree.id
    user = house.user
    query = (
        select(InviteToken)
        .where(InviteToken.tree_id == tree_id)
        .options(
            joinedload(InviteToken.family_node),
            joinedload(InviteToken.created_by),
            joinedload(InviteToken.used_by),
        )
        .order_by(InviteToken.created_at.desc())
        .limit(100)
    )
    if not house.is_admin:
        query = query.where(InviteToken.created_by_user_id == user.id)
    if not house.has_full_house_access:
        visible = visible_node_ids(_load_nodes(db, tree_id), house.membership)
        query = query.where(InviteToken.family_node_id.in_(visible))
    return [invite_payload(invite) for invite in db.scalars(query).all()]


@router.delete("/invites/{invite_id}", response_model=InviteRead)
def revoke_invite(
    invite_id: int, request: Request, house: HouseMember, db: DbSession
) -> InviteRead:
    user = house.user
    tree_id = house.tree.id
    invite = db.scalar(
        select(InviteToken)
        .where(InviteToken.id == invite_id)
        .options(
            joinedload(InviteToken.family_node),
            joinedload(InviteToken.created_by),
            joinedload(InviteToken.used_by),
        )
        .with_for_update(of=InviteToken)
    )
    if invite is None or invite.tree_id != tree_id:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if not house.is_admin and invite.created_by_user_id != user.id:
        raise HTTPException(status_code=403, detail="You cannot revoke this invitation.")
    if not house.has_full_house_access:
        visible = visible_node_ids(_load_nodes(db, tree_id), house.membership)
        if invite.family_node_id not in visible:
            raise HTTPException(status_code=404, detail="Invitation not found.")
    if invite.used_at is not None:
        raise HTTPException(status_code=409, detail="This invitation was already used.")
    if invite.revoked_at is not None:
        raise HTTPException(status_code=409, detail="This invitation is already revoked.")

    invite.revoked_at = utcnow()
    record_audit(
        db,
        "invite.revoked",
        actor=user,
        tree_id=invite.tree_id,
        target_type="invite",
        target_id=invite.id,
        detail={"node": invite.family_node.full_name if invite.family_node else None},
        request=request,
    )
    db.commit()
    return invite_payload(invite)


@router.get("/requests", response_model=list[VouchRequestRead])
def list_vouch_requests(
    house: HouseMember,
    db: DbSession,
    status_filter: Literal["pending", "approved", "rejected", "all"] = Query(
        default="pending", alias="status"
    ),
    limit: int = 50,
) -> list[VouchRequestRead]:
    tree_id = house.tree.id
    user = house.user
    nodes = _load_nodes(db, tree_id)
    query = (
        select(VouchRequest)
        .where(VouchRequest.tree_id == tree_id)
        .options(
            joinedload(VouchRequest.claimant),
            joinedload(VouchRequest.claimed_node),
            selectinload(VouchRequest.approvals).selectinload(VouchApproval.voucher),
        )
        .order_by(VouchRequest.created_at.desc())
        .limit(max(1, min(limit, 100)))
    )
    if not house.has_full_house_access:
        visible = visible_node_ids(nodes, house.membership)
        query = query.where(VouchRequest.claimed_node_id.in_(visible))
    if status_filter != "all":
        query = query.where(VouchRequest.status == VouchStatus(status_filter))
    requests = list(db.scalars(query).all())
    return [vouch_request_payload(item, user, nodes) for item in requests]


@router.post("/requests/{request_id}/vouch", response_model=VouchActionResponse)
def vouch_for_request(
    request_id: int,
    payload: VouchCreate,
    request: Request,
    house: HouseMember,
    db: DbSession,
) -> VouchActionResponse:
    user = house.user
    tree_id = house.tree.id
    vouch_request = db.scalar(
        select(VouchRequest)
        .where(VouchRequest.id == request_id, VouchRequest.tree_id == tree_id)
        .options(
            joinedload(VouchRequest.claimant),
            joinedload(VouchRequest.claimed_node),
            selectinload(VouchRequest.approvals).selectinload(VouchApproval.voucher),
        )
        .with_for_update(of=VouchRequest)
    )
    if vouch_request is None:
        raise HTTPException(status_code=404, detail="Lobby request not found.")
    if vouch_request.status != VouchStatus.PENDING:
        raise HTTPException(
            status_code=409, detail="This lobby request has already been decided."
        )
    if vouch_request.claimant_user_id == user.id:
        raise HTTPException(status_code=400, detail="You cannot vouch for your own request.")

    claimed_node = vouch_request.claimed_node
    nodes = _load_nodes(db, tree_id)
    if claimed_node.id not in visible_node_ids(nodes, house.membership):
        raise HTTPException(status_code=404, detail="Lobby request not found.")
    if db.scalar(
        select(FamilyMembership.id).where(FamilyMembership.node_id == claimed_node.id)
    ) is not None:
        raise HTTPException(
            status_code=409,
            detail="This family place has already been claimed by someone else.",
        )
    duplicate = db.scalar(
        select(VouchApproval.id).where(
            VouchApproval.request_id == vouch_request.id,
            VouchApproval.voucher_user_id == user.id,
        )
    )
    if duplicate is not None:
        raise HTTPException(status_code=409, detail="You have already vouched for this request.")

    try:
        approval = VouchApproval(
            request_id=vouch_request.id,
            voucher_user_id=user.id,
            voucher=user,
            note=(payload.note or "").strip() or None,
        )
        vouch_request.approvals.append(approval)
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="You have already vouched for this request.") from None

    valid_approvals: list[VouchApproval] = []
    keeper_approved = False
    for item in vouch_request.approvals:
        voter_membership = membership_for_tree(item.voucher, tree_id)
        if voter_membership is None:
            continue
        if item.voucher.status != UserStatus.ACTIVE or not item.voucher.is_verified:
            continue
        valid_approvals.append(item)
        if voter_membership.role == UserRole.TREE_ADMIN:
            keeper_approved = True
    approvals_count = len(valid_approvals)
    scope_anchor = branch_scope_for_node(claimed_node, nodes)
    promoted = False
    if approvals_count == 0:
        message = "Vouch recorded."
    elif approvals_count < 2:
        message = (
            "Vouch recorded. One more family member is needed"
            + ("" if keeper_approved else ", along with the house keeper")
            + "."
        )
    elif not keeper_approved:
        message = (
            "Two approvals are recorded, but the house keeper must approve "
            "before membership activates."
        )
    else:
        message = "Approvals are complete."

    if approvals_count >= 2 and keeper_approved:
        claimant = vouch_request.claimant
        conflicting = db.scalar(
            select(FamilyMembership.id).where(
                FamilyMembership.node_id == claimed_node.id
            )
        )
        if conflicting is not None:
            db.rollback()
            raise HTTPException(
                status_code=409,
                detail="This family place was claimed by someone else while you were reviewing.",
            )
        had_memberships = bool(claimant.memberships)
        add_membership(
            db,
            claimant,
            claimed_node,
            UserRole.MEMBER,
            access_branch_id=scope_anchor.id,
        )
        vouch_request.status = VouchStatus.APPROVED
        vouch_request.decided_at = utcnow()
        vouch_request.decided_by_user_id = user.id
        promoted = True
        message = (
            f"Welcome home, {claimant.full_name}. Their place is now linked to the "
            f"{scope_anchor.full_name} branch."
        )

    record_audit(
        db,
        "vouch.recorded",
        actor=user,
        tree_id=tree_id,
        target_type="vouch_request",
        target_id=vouch_request.id,
        detail={
            "claimed_node": claimed_node.full_name,
            "approvals": approvals_count,
            "keeper_approved": keeper_approved,
            "access_branch_id": scope_anchor.id,
        },
        request=request,
    )
    if promoted:
        record_audit(
            db,
            "membership.promoted",
            actor=user,
            tree_id=tree_id,
            target_type="user",
            target_id=vouch_request.claimant_user_id,
            detail={
                "path": "multi_house_vouch" if had_memberships else "two_person_vouch",
                "node": claimed_node.full_name,
            },
            request=request,
        )
    db.commit()
    db.refresh(vouch_request)
    return VouchActionResponse(
        request=vouch_request_payload(vouch_request, user, nodes),
        promoted=promoted,
        message=message,
    )


@router.post("/requests/{request_id}/reject", response_model=VouchRequestRead)
def reject_request(
    request_id: int,
    request: Request,
    admin: HouseAdmin,
    db: DbSession,
) -> VouchRequestRead:
    admin_user = admin.user
    tree_id = admin.tree.id
    vouch_request = db.scalar(
        select(VouchRequest)
        .where(VouchRequest.id == request_id, VouchRequest.tree_id == tree_id)
        .options(
            joinedload(VouchRequest.claimant),
            joinedload(VouchRequest.claimed_node),
            selectinload(VouchRequest.approvals).selectinload(VouchApproval.voucher),
        )
        .with_for_update(of=VouchRequest)
    )
    if vouch_request is None:
        raise HTTPException(status_code=404, detail="Lobby request not found.")
    if vouch_request.status != VouchStatus.PENDING:
        raise HTTPException(status_code=409, detail="This request has already been decided.")

    vouch_request.status = VouchStatus.REJECTED
    vouch_request.decided_at = utcnow()
    vouch_request.decided_by_user_id = admin_user.id
    claimant = vouch_request.claimant
    if not claimant.memberships:
        # Only a pure pending applicant is rejected globally. A member of other
        # houses keeps their active account and primary membership untouched.
        claimant.status = UserStatus.REJECTED
        claimant.role = UserRole.PENDING_VOUCH
    record_audit(
        db,
        "lobby.rejected",
        actor=admin_user,
        tree_id=tree_id,
        target_type="vouch_request",
        target_id=vouch_request.id,
        detail={
            "claimant": vouch_request.claimant.full_name,
            "node": vouch_request.claimed_node.full_name,
        },
        request=request,
    )
    db.commit()
    nodes = _load_nodes(db, tree_id)
    return vouch_request_payload(vouch_request, admin_user, nodes)
