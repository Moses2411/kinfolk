"""Tests for the kinship naming engine."""

from __future__ import annotations

from sqlalchemy import select

from app import kinship
from app.models import FamilyNode, User


def _node(db, name: str, generation: int | None = None) -> FamilyNode:
    matches = db.scalars(select(FamilyNode).where(FamilyNode.full_name == name)).all()
    if generation is not None:
        matches = [n for n in matches if n.generation == generation]
    assert matches, f"node {name!r} (gen {generation}) not found"
    return matches[0]


def _nodes(db) -> list[FamilyNode]:
    return list(db.scalars(select(FamilyNode)).all())


def test_kinship_names_for_a_branch_member(db):
    admin = db.scalars(select(User).where(User.full_name == "Moses")).one()
    viewer = admin.family_node
    nodes = _nodes(db)

    def rel(name: str, generation: int | None = None) -> str:
        return kinship.relationship_to(viewer, _node(db, name, generation), nodes)

    assert rel("Joseph", 0) == "father"
    assert rel("Veronica", 0) == "mother"
    assert rel("Blessing") == "sister"
    assert rel("Gloria") == "sister"
    assert rel("Ella") == "niece"
    assert rel("Eldad") == "nephew"
    assert rel("David") == "nephew"


def test_kinship_names_for_a_grandchild(db):
    david = _node(db, "David", 2)
    nodes = _nodes(db)

    def rel(name: str, generation: int | None = None) -> str:
        return kinship.relationship_to(david, _node(db, name, generation), nodes)

    assert rel("Joseph", 0) == "maternal grandfather"
    assert rel("Veronica", 0) == "maternal grandmother"
    assert rel("Blessing") == "mother"
    assert rel("Moses") == "maternal uncle"
    assert rel("Gloria") == "maternal aunt"
    assert rel("Ella") == "sister"
    assert rel("Joseph", 2) == "brother"
    assert rel("Uriel") == "1st cousin"
    assert rel("Shalva") == "1st cousin"
