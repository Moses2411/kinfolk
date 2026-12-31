"""Seed idempotency: repeated boot seeds must never collapse duplicate names."""

from __future__ import annotations

from sqlalchemy import func, select

from app.config import get_settings
from app.models import FamilyNode, FamilyPost, FamilyTree, User
from app.seed import seed_database


def test_seed_is_idempotent_and_preserves_root_grandchild_distinction(client, session_factory):
    settings = get_settings()
    with session_factory() as db:
        first = seed_database(db, settings, include_public_houses=True)
        second = seed_database(db, settings, include_public_houses=True)
        assert first["tree_id"] == second["tree_id"]
        assert first["public_houses"] == second["public_houses"] == 6
        assert db.scalar(select(func.count(FamilyTree.id))) == 7
        assert db.scalar(select(func.count(User.id))) == 7

        mcf = db.scalar(
            select(FamilyTree).where(FamilyTree.slug == settings.family_tree_slug)
        )
        assert mcf is not None
        assert db.scalar(
            select(func.count(FamilyNode.id)).where(FamilyNode.tree_id == mcf.id)
        ) == 18
        assert db.scalar(
            select(func.count(FamilyPost.id)).where(FamilyPost.tree_id == mcf.id)
        ) == 3
        assert db.scalar(
            select(func.count(FamilyTree.id)).where(
                FamilyTree.slug != settings.family_tree_slug
            )
        ) == 6

        josephs = list(
            db.scalars(
                select(FamilyNode)
                .where(FamilyNode.tree_id == mcf.id, FamilyNode.full_name == "Joseph")
                .order_by(FamilyNode.generation)
            ).all()
        )
        veronicas = list(
            db.scalars(
                select(FamilyNode)
                .where(FamilyNode.tree_id == mcf.id, FamilyNode.full_name == "Veronica")
                .order_by(FamilyNode.generation)
            ).all()
        )
        assert [(node.generation, node.birth_order) for node in josephs] == [(0, 1), (2, 4)]
        assert [(node.generation, node.birth_order) for node in veronicas] == [(0, 2), (2, 2)]
        root_joseph = josephs[0]
        root_veronica = veronicas[0]
        assert root_joseph.parent_node_id is None
        assert root_veronica.parent_node_id is None
        assert root_joseph.spouse_node_id == root_veronica.id
        assert root_veronica.spouse_node_id == root_joseph.id
        assert josephs[1].parent_node_id is not None
        assert veronicas[1].parent_node_id is not None
