"""Relationship-qualified display names for posts, stories and comments.

When a viewer belongs to the same family house as an author, names appear as
"nephew David", "grandmother Esther", etc. so family context is visible right
in the feed. Viewers outside the house (or authors with no claimed tree place)
see the plain full name.
"""

from __future__ import annotations

import weakref

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import kinship
from app.membership import membership_for_tree
from app.models import FamilyNode, User

# Memberships/nodes for a request's short-lived session, keyed so lists of
# posts/stories/comments don't re-query the tree for every single item.
_NODE_CACHE: weakref.WeakKeyDictionary[Session, dict[int, list[FamilyNode]]] = (
    weakref.WeakKeyDictionary()
)


def _nodes_for(db: Session, tree_id: int) -> list[FamilyNode]:
    by_tree = _NODE_CACHE.get(db)
    if by_tree is None:
        by_tree = {}
        _NODE_CACHE[db] = by_tree
    if tree_id not in by_tree:
        by_tree[tree_id] = list(
            db.scalars(select(FamilyNode).where(FamilyNode.tree_id == tree_id)).all()
        )
    return by_tree[tree_id]


def relationship_of(
    viewer: User | None,
    author: User | None,
    tree_id: int | None,
    db: Session | None,
) -> str | None:
    """Human-readable relationship of ``author`` to ``viewer`` in ``tree_id``."""
    if db is None or viewer is None or author is None or tree_id is None:
        return None
    if viewer.id == author.id:
        return None
    viewer_membership = membership_for_tree(viewer, tree_id)
    author_membership = membership_for_tree(author, tree_id)
    if (
        viewer_membership is None
        or viewer_membership.node_id is None
        or author_membership is None
        or author_membership.node_id is None
    ):
        return None
    nodes = _nodes_for(db, tree_id)
    index = {node.id: node for node in nodes}
    viewer_node = index.get(viewer_membership.node_id)
    author_node = index.get(author_membership.node_id)
    if viewer_node is None or author_node is None:
        return None
    term = kinship.relationship_to(viewer_node, author_node, nodes)
    if not term or term == "you":
        return None
    return term


def display_author_name(
    viewer: User | None,
    author: User | None,
    tree_id: int | None,
    db: Session | None,
    fallback: str,
) -> str:
    """Prefix an author's name with their relationship to the viewer."""
    term = relationship_of(viewer, author, tree_id, db)
    return f"{term} {fallback}" if term else fallback
