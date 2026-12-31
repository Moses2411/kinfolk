"""Lineage tree reads and household node management."""

from __future__ import annotations

import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.auth import AdminUser, require_verified_member
from app.database import get_db
from app.discover_service import COVER_THEMES
from app.graph import can_add_child, can_manage_node
from app.media_service import delete_asset_files
from app.models import (
    FamilyNode,
    FamilyPost,
    FamilyTree,
    InviteToken,
    MediaAsset,
    User,
    UserRole,
    VouchRequest,
)
from app.presenters import build_node_detail, build_tree_payload
from app.schemas import (
    ChildCreate,
    FamilySettingsUpdate,
    MessageResponse,
    NodeDetailResponse,
    NodePhotoUpdate,
    NodeUpdate,
    TreePayload,
    TreePhotoUpdate,
)

router = APIRouter(prefix="/api/tree", tags=["tree"])
DbSession = Annotated[Session, Depends(get_db)]
Member = Annotated[User, Depends(require_verified_member)]

ADMIN_ONLY_FIELDS = {
    "gender",
    "birth_order",
    "seniority_rank",
    "is_twin",
    "twin_group",
    "managed_by_parent_id",
}


def _tree_for(user: User, db: Session) -> FamilyTree:
    if user.family_node is None:
        raise HTTPException(status_code=403, detail="Your account is not linked to a tree.")
    tree = db.get(FamilyTree, user.family_node.tree_id)
    if tree is None:
        raise HTTPException(status_code=404, detail="Family tree not found.")
    return tree


def _all_nodes(db: Session, tree_id: int) -> list[FamilyNode]:
    return list(
        db.scalars(select(FamilyNode).where(FamilyNode.tree_id == tree_id)).all()
    )


def _load_node(db: Session, tree_id: int, node_id: int) -> FamilyNode:
    node = db.get(FamilyNode, node_id)
    if node is None or node.tree_id != tree_id:
        raise HTTPException(status_code=404, detail="Family member not found.")
    return node


@router.get("", response_model=TreePayload)
def get_tree(user: Member, db: DbSession) -> TreePayload:
    tree = _tree_for(user, db)
    nodes = _all_nodes(db, tree.id)
    return build_tree_payload(tree, nodes, user, db)


@router.patch("/settings", response_model=TreePayload)
def update_tree_settings(
    payload: FamilySettingsUpdate,
    request: Request,
    admin: AdminUser,
    db: DbSession,
) -> TreePayload:
    tree = _tree_for(admin, db)
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=400, detail="No changes were supplied.")
    if "name" in changes and changes["name"] is None:
        raise HTTPException(status_code=422, detail="A house name cannot be blank.")
    if "cover_theme" in changes:
        if changes["cover_theme"] not in COVER_THEMES:
            raise HTTPException(
                status_code=422,
                detail=f"Choose a cover theme from: {', '.join(COVER_THEMES)}.",
            )
    for field, value in changes.items():
        setattr(tree, field, value.strip() if isinstance(value, str) else value)
    record_audit(
        db,
        "family.settings_updated",
        actor=admin,
        tree_id=tree.id,
        target_type="family_tree",
        target_id=tree.id,
        detail={"fields": sorted(changes.keys()), "name": tree.name},
        request=request,
    )
    db.commit()
    db.refresh(tree)
    nodes = _all_nodes(db, tree.id)
    return build_tree_payload(tree, nodes, admin, db)


@router.get("/nodes/{node_id}", response_model=NodeDetailResponse)
def get_node(node_id: int, user: Member, db: DbSession) -> NodeDetailResponse:
    tree = _tree_for(user, db)
    node = _load_node(db, tree.id, node_id)
    nodes = _all_nodes(db, tree.id)
    return build_node_detail(db, node, nodes, user)


@router.patch("/nodes/{node_id}", response_model=NodeDetailResponse)
def update_node(
    node_id: int,
    payload: NodeUpdate,
    request: Request,
    user: Member,
    db: DbSession,
) -> NodeDetailResponse:
    tree = _tree_for(user, db)
    node = _load_node(db, tree.id, node_id)
    if not can_manage_node(user, node):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only edit your own node or a child in your household.",
        )

    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=400, detail="No changes were supplied.")
    for required_field in ("full_name", "birth_order", "is_twin"):
        if required_field in changes and changes[required_field] is None:
            raise HTTPException(
                status_code=422, detail=f"{required_field.replace('_', ' ').title()} cannot be blank."
            )
    if user.role != UserRole.TREE_ADMIN and ADMIN_ONLY_FIELDS.intersection(changes):
        raise HTTPException(
            status_code=403,
            detail="Only a tree admin can change lineage order or twin metadata.",
        )

    if "managed_by_parent_id" in changes and changes["managed_by_parent_id"] is not None:
        guardian = db.get(FamilyNode, changes["managed_by_parent_id"])
        if guardian is None or guardian.tree_id != tree.id:
            raise HTTPException(status_code=422, detail="The selected guardian is not in this tree.")
        if guardian.id == node.id:
            raise HTTPException(status_code=422, detail="A person cannot manage themselves.")

    for field, value in changes.items():
        setattr(node, field, value.strip() if isinstance(value, str) else value)

    record_audit(
        db,
        "node.updated",
        actor=user,
        tree_id=tree.id,
        target_type="family_node",
        target_id=node.id,
        detail={"fields": sorted(changes.keys()), "name": node.full_name},
        request=request,
    )
    db.commit()
    db.refresh(node)
    nodes = _all_nodes(db, tree.id)
    return build_node_detail(db, node, nodes, user)


@router.post("/nodes/{node_id}/photo", response_model=NodeDetailResponse)
def set_profile_photo(
    node_id: int,
    payload: NodePhotoUpdate,
    request: Request,
    user: Member,
    db: DbSession,
) -> NodeDetailResponse:
    """Attach a square profile photograph to a family node.

    Members can set their own picture and pictures for unclaimed minors in
    their household; tree admins can upload on behalf of any member.
    """

    tree = _tree_for(user, db)
    node = _load_node(db, tree.id, node_id)
    if not can_manage_node(user, node):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only change the photograph for your own place or a minor in your household.",
        )
    asset = db.get(MediaAsset, payload.asset_id)
    if (
        asset is None
        or asset.uploader_user_id != user.id
        or asset.purpose != "profile"
        or asset.post_id is not None
        or asset.node_id not in (None, node.id)
    ):
        raise HTTPException(
            status_code=422,
            detail="Upload a square profile photograph first, then attach it to this place.",
        )
    previous = node.profile_photo
    old_asset = previous if previous is not None and previous.id != asset.id else None
    asset.node_id = node.id
    if old_asset is not None:
        db.delete(old_asset)
    record_audit(
        db,
        "node.photo_updated",
        actor=user,
        tree_id=tree.id,
        target_type="family_node",
        target_id=node.id,
        detail={"name": node.full_name, "on_behalf": node.id != user.family_node_id},
        request=request,
    )
    db.commit()
    if old_asset is not None:
        delete_asset_files(old_asset)
    db.expire_all()
    refreshed = db.get(FamilyNode, node.id)
    if refreshed is None:
        raise HTTPException(status_code=404, detail="Family member not found.")
    nodes = _all_nodes(db, tree.id)
    return build_node_detail(db, refreshed, nodes, user)


@router.post("/photo", response_model=TreePayload)
def set_tree_photo(
    payload: TreePhotoUpdate,
    request: Request,
    admin: AdminUser,
    db: DbSession,
) -> TreePayload:
    """Attach a square profile picture to the family house itself."""

    tree = _tree_for(admin, db)
    asset = db.get(MediaAsset, payload.asset_id)
    if (
        asset is None
        or asset.uploader_user_id != admin.id
        or asset.purpose != "tree"
        or asset.post_id is not None
        or asset.node_id is not None
        or asset.tree_id not in (None, tree.id)
    ):
        raise HTTPException(
            status_code=422,
            detail="Upload a house profile picture first, then attach it.",
        )
    previous = tree.profile_photo
    old_asset = previous if previous is not None and previous.id != asset.id else None
    asset.tree_id = tree.id
    if old_asset is not None:
        db.delete(old_asset)
    record_audit(
        db,
        "tree.photo_updated",
        actor=admin,
        tree_id=tree.id,
        target_type="family_tree",
        target_id=tree.id,
        detail={"name": tree.name},
        request=request,
    )
    db.commit()
    if old_asset is not None:
        delete_asset_files(old_asset)
    db.expire_all()
    refreshed = db.get(FamilyTree, tree.id)
    if refreshed is None:
        raise HTTPException(status_code=404, detail="Family tree not found.")
    nodes = _all_nodes(db, tree.id)
    return build_tree_payload(refreshed, nodes, admin, db)


@router.post(
    "/nodes/{node_id}/children",
    response_model=NodeDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_child(
    node_id: int,
    payload: ChildCreate,
    request: Request,
    user: Member,
    db: DbSession,
) -> NodeDetailResponse:
    tree = _tree_for(user, db)
    parent = _load_node(db, tree.id, node_id)
    if not can_add_child(user, parent):
        raise HTTPException(
            status_code=403,
            detail="You can only add a child beneath your own node.",
        )

    siblings = list(
        db.scalars(select(FamilyNode).where(FamilyNode.parent_node_id == parent.id)).all()
    )
    next_birth_order = (
        payload.birth_order
        if payload.birth_order is not None
        else max((item.birth_order for item in siblings), default=0) + 1
    )
    seniority = None
    if parent.generation == 1:
        ranks = [
            item.seniority_rank
            for item in db.scalars(
                select(FamilyNode).where(
                    FamilyNode.tree_id == tree.id,
                    FamilyNode.generation == 2,
                    FamilyNode.seniority_rank.is_not(None),
                )
            ).all()
        ]
        seniority = max(ranks, default=0) + 1

    twin_group = payload.twin_group
    if payload.is_twin and not twin_group:
        twin_group = f"twins-{secrets.token_hex(3)}"

    child = FamilyNode(
        tree_id=tree.id,
        full_name=payload.full_name,
        gender=payload.gender,
        generation=parent.generation + 1,
        birth_order=next_birth_order,
        seniority_rank=seniority,
        is_twin=payload.is_twin,
        twin_group=twin_group,
        parent_node_id=parent.id,
        other_parent_node_id=parent.spouse_node_id,
        managed_by_parent_id=parent.id,
        notes=payload.notes,
    )
    db.add(child)
    db.flush()
    record_audit(
        db,
        "node.child_added",
        actor=user,
        tree_id=tree.id,
        target_type="family_node",
        target_id=child.id,
        detail={"parent": parent.full_name, "child": child.full_name},
        request=request,
    )
    db.commit()
    db.refresh(child)
    nodes = _all_nodes(db, tree.id)
    return build_node_detail(db, child, nodes, user)


@router.delete("/nodes/{node_id}", response_model=MessageResponse)
def delete_node(
    node_id: int,
    request: Request,
    user: Member,
    db: DbSession,
) -> MessageResponse:
    tree = _tree_for(user, db)
    node = _load_node(db, tree.id, node_id)
    if node.generation == 0:
        raise HTTPException(status_code=409, detail="The family roots cannot be removed.")
    if node.claimed_by_user is not None:
        raise HTTPException(
            status_code=409,
            detail="A claimed family place cannot be deleted. Remove the member first.",
        )
    if user.role != UserRole.TREE_ADMIN:
        allowed = (
            user.family_node_id is not None
            and node.managed_by_parent_id == user.family_node_id
        )
        if not allowed:
            raise HTTPException(
                status_code=403,
                detail="You can only remove an unclaimed child in your household.",
            )

    child_count = db.scalar(
        select(func.count(FamilyNode.id)).where(FamilyNode.parent_node_id == node.id)
    )
    if child_count:
        raise HTTPException(
            status_code=409, detail="This person still has descendants in the tree."
        )
    if db.scalar(select(FamilyPost.id).where(FamilyPost.branch_node_id == node.id)) is not None:
        raise HTTPException(
            status_code=409, detail="This branch still has posts attached to it."
        )
    if db.scalar(select(InviteToken.id).where(InviteToken.family_node_id == node.id)) is not None:
        raise HTTPException(
            status_code=409, detail="This node is referenced by invitation history."
        )
    if db.scalar(select(VouchRequest.id).where(VouchRequest.claimed_node_id == node.id)) is not None:
        raise HTTPException(
            status_code=409, detail="This node is referenced by vouch history."
        )

    record_audit(
        db,
        "node.deleted",
        actor=user,
        tree_id=tree.id,
        target_type="family_node",
        target_id=node.id,
        detail={"name": node.full_name, "generation": node.generation},
        request=request,
    )
    db.delete(node)
    db.commit()
    return MessageResponse(message=f"{node.full_name} was removed from the tree.")
