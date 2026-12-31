"""Kinship naming: describe how one family member is related to another.

Produces natural-language terms such as ``maternal grandfather``, ``uncle``,
``niece``, ``1st cousin`` and ``son`` by walking the parent graph and mapping
generation distances (and gender) onto standard relationship names.
"""

from __future__ import annotations

from app.models import FamilyNode


def _parents(node: FamilyNode, index: dict[int, FamilyNode]) -> list[FamilyNode]:
    parents: list[FamilyNode] = []
    if node.parent_node_id and node.parent_node_id in index:
        parents.append(index[node.parent_node_id])
    if (
        node.other_parent_node_id
        and node.other_parent_node_id in index
        and node.other_parent_node_id != node.parent_node_id
    ):
        parents.append(index[node.other_parent_node_id])
    return parents


def _gendered(node: FamilyNode, male: str, female: str, neutral: str) -> str:
    if node.gender == "male":
        return male
    if node.gender == "female":
        return female
    return neutral


def _side_word(node: FamilyNode) -> str:
    """The paternal/maternal side a parent link belongs to."""
    if node.gender == "male":
        return "paternal"
    if node.gender == "female":
        return "maternal"
    return ""


def _up_path(
    start_id: int,
    target_id: int,
    index: dict[int, FamilyNode],
    seen: set[int] | None = None,
) -> list[int] | None:
    """Path of node ids from ``start_id`` up to ``target_id`` (inclusive)."""
    if seen is None:
        seen = set()
    if start_id in seen:
        return None
    seen.add(start_id)
    if start_id == target_id:
        return [start_id]
    node = index.get(start_id)
    if node is None:
        return None
    for parent in _parents(node, index):
        result = _up_path(parent.id, target_id, index, seen)
        if result is not None:
            return [start_id] + result
    return None


def _ancestor_depths(node_id: int, index: dict[int, FamilyNode]) -> dict[int, int]:
    depths: dict[int, int] = {}

    def walk(current_id: int, depth: int) -> None:
        if current_id in depths and depths[current_id] <= depth:
            return
        depths[current_id] = depth
        node = index[current_id]
        for parent in _parents(node, index):
            walk(parent.id, depth + 1)

    walk(node_id, 0)
    return depths


def _side_of(start_id: int, ancestor_id: int, index: dict[int, FamilyNode]) -> str:
    path = _up_path(start_id, ancestor_id, index)
    if path and len(path) >= 2 and path[1] in index:
        return _side_word(index[path[1]])
    return ""


def _ordinal(n: int) -> str:
    if 10 <= n % 100 <= 20:
        return f"{n}th"
    return {1: "1st", 2: "2nd", 3: "3rd"}.get(n % 10, f"{n}th")


def _removed(m: int) -> str:
    if m == 1:
        return " once removed"
    if m == 2:
        return " twice removed"
    return f" {m}× removed"


def _ancestor_term(
    viewer: FamilyNode,
    target: FamilyNode,
    up: list[int],
    index: dict[int, FamilyNode],
) -> str:
    """``target`` is an ancestor of ``viewer``; name that relationship."""
    depth = len(up) - 1
    side = _side_word(index[up[1]]) if depth >= 2 and up[1] in index else ""
    if depth == 1:
        return _gendered(target, "father", "mother", "parent")
    if depth == 2:
        base = _gendered(target, "grandfather", "grandmother", "grandparent")
        return f"{side} {base}".strip() if side else base
    great = "great-" * (depth - 2)
    base = _gendered(target, "grandfather", "grandmother", "grandparent")
    return f"{side} {great}{base}".strip() if side else f"{great}{base}"


def _descendant_term(target: FamilyNode, depth: int) -> str:
    if depth == 1:
        return _gendered(target, "son", "daughter", "child")
    if depth == 2:
        return _gendered(target, "grandson", "granddaughter", "grandchild")
    great = "great-" * (depth - 2)
    return great + _gendered(target, "grandson", "granddaughter", "grandchild")


def _collateral_term(target: FamilyNode, g_v: int, g_t: int) -> str:
    """Nephew/niece and cousin relationships (uncle/aunt handled by caller)."""
    if g_v == 1 and g_t == 2:
        return _gendered(target, "nephew", "niece", "nephew/niece")
    if g_v == 1 and g_t >= 3:
        great = "great-" * (g_t - 2)
        return great + _gendered(target, "nephew", "niece", "nephew/niece")
    n = min(g_v, g_t) - 1
    m = abs(g_v - g_t)
    if m == 0:
        return f"{_ordinal(n)} cousin"
    return f"{_ordinal(n)} cousin{_removed(m)}"


def relationship_to(
    viewer: FamilyNode,
    target: FamilyNode,
    nodes: list[FamilyNode],
) -> str:
    """Human-readable relationship of ``target`` relative to ``viewer``."""
    index = {node.id: node for node in nodes}
    if viewer.id == target.id:
        return "you"

    # Spouse.
    if viewer.spouse_node_id == target.id or target.spouse_node_id == viewer.id:
        return _gendered(target, "husband", "wife", "spouse")

    # Target is an ancestor of the viewer.
    up = _up_path(viewer.id, target.id, index)
    if up is not None and len(up) > 1:
        return _ancestor_term(viewer, target, up, index)

    # Target is a descendant of the viewer.
    down = _up_path(target.id, viewer.id, index)
    if down is not None and len(down) > 1:
        return _descendant_term(target, len(down) - 1)

    # Siblings.
    viewer_parents = {parent.id for parent in _parents(viewer, index)}
    target_parents = {parent.id for parent in _parents(target, index)}
    if viewer_parents & target_parents:
        return _gendered(target, "brother", "sister", "sibling")

    # Collateral relatives via a common ancestor.
    viewer_anc = _ancestor_depths(viewer.id, index)
    target_anc = _ancestor_depths(target.id, index)
    common = (set(viewer_anc) & set(target_anc)) - {viewer.id, target.id}
    if common:
        ancestor_id = min(common, key=lambda a: viewer_anc[a] + target_anc[a])
        g_v = viewer_anc[ancestor_id]
        g_t = target_anc[ancestor_id]
        if g_v >= 2 and g_t == 1:
            # Target is the viewer's uncle/aunt (possibly great-…).
            side = _side_of(viewer.id, ancestor_id, index)
            term = _gendered(target, "uncle", "aunt", "aunt/uncle")
            if g_v > 2:
                term = ("great-" * (g_v - 2)) + term
            return f"{side} {term}".strip() if side else term
        return _collateral_term(target, g_v, g_t)

    return "relative"
