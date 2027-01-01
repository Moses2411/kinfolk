"""Graph helpers for lineage, branch scoping and permissions."""

from __future__ import annotations

from collections import defaultdict, deque

from app.models import FamilyMembership, FamilyNode, UserRole


def ordered_nodes(nodes: list[FamilyNode]) -> list[FamilyNode]:
    return sorted(
        nodes,
        key=lambda node: (
            node.generation,
            node.seniority_rank if node.seniority_rank is not None else 10_000,
            node.birth_order,
            node.full_name.casefold(),
        ),
    )


def node_index(nodes: list[FamilyNode]) -> dict[int, FamilyNode]:
    return {node.id: node for node in nodes}


def roots(nodes: list[FamilyNode]) -> list[FamilyNode]:
    return sorted(
        [node for node in nodes if node.generation == 0], key=lambda n: n.birth_order
    )


def branch_of(
    node: FamilyNode, index: dict[int, FamilyNode]
) -> FamilyNode | None:
    """Return the Generation-1 ancestor that anchors this node's branch."""

    current: FamilyNode | None = node
    visited: set[int] = set()
    while current is not None and current.generation > 1:
        if current.id in visited:
            return None
        visited.add(current.id)
        current = index.get(current.parent_node_id) if current.parent_node_id else None
    if current is not None and current.generation == 1:
        return current
    return None


def descendant_ids(nodes: list[FamilyNode], root_id: int | None) -> set[int]:
    if root_id is None:
        return set()
    children: dict[int, list[int]] = defaultdict(list)
    for node in nodes:
        if node.parent_node_id:
            children[node.parent_node_id].append(node.id)
        if node.managed_by_parent_id and node.managed_by_parent_id != node.parent_node_id:
            children[node.managed_by_parent_id].append(node.id)
    found: set[int] = set()
    queue = deque(children.get(root_id, []))
    while queue:
        current = queue.popleft()
        if current in found:
            continue
        found.add(current)
        queue.extend(children.get(current, []))
    return found


def ancestor_ids(nodes: list[FamilyNode], start_id: int) -> set[int]:
    index = node_index(nodes)
    found: set[int] = set()
    current = index.get(start_id)
    while current is not None:
        if current.id in found:
            break
        found.add(current.id)
        current = index.get(current.parent_node_id) if current.parent_node_id else None
    return found


def can_manage_node(membership: FamilyMembership | None, node: FamilyNode) -> bool:
    if membership is None or membership.tree_id != node.tree_id:
        return False
    if membership.role == UserRole.TREE_ADMIN:
        return True
    if node.id == membership.node_id:
        return True
    # A member manages unclaimed minor children in their household. Once a
    # child has claimed their own account, their record belongs to them.
    if node.claim_membership is not None:
        return False
    return (
        node.managed_by_parent_id == membership.node_id
        or node.parent_node_id == membership.node_id
    )


def can_add_child(membership: FamilyMembership | None, node: FamilyNode) -> bool:
    if membership is None or membership.tree_id != node.tree_id:
        return False
    if membership.role == UserRole.TREE_ADMIN:
        return True
    return node.id == membership.node_id


def can_invite_node(
    membership: FamilyMembership | None, node: FamilyNode, nodes: list[FamilyNode]
) -> bool:
    if membership is None or membership.tree_id != node.tree_id:
        return False
    if membership.role == UserRole.TREE_ADMIN:
        return True
    return node.id in descendant_ids(nodes, membership.node_id)


def is_branch_relative(voter: FamilyNode | None, claimed: FamilyNode, nodes: list[FamilyNode]) -> bool:
    if voter is None:
        return False
    index = node_index(nodes)
    voter_branch = branch_of(voter, index)
    claimed_branch = branch_of(claimed, index)
    if voter_branch is None or claimed_branch is None:
        return False
    return voter_branch.id == claimed_branch.id


def _gender_relation(gender: str | None, male: str, female: str, neutral: str) -> str:
    if gender == "male":
        return male
    if gender == "female":
        return female
    return neutral


def build_adjacency(
    nodes: list[FamilyNode],
) -> dict[int, list[tuple[int, str]]]:
    """Undirected graph of parent/child and spousal edges with relation labels."""

    index = node_index(nodes)
    adjacency: dict[int, list[tuple[int, str]]] = defaultdict(list)
    for node in nodes:
        parent = index.get(node.parent_node_id) if node.parent_node_id else None
        if parent:
            adjacency[node.id].append(
                (parent.id, _gender_relation(parent.gender, "father", "mother", "parent"))
            )
            adjacency[parent.id].append(
                (node.id, _gender_relation(node.gender, "son", "daughter", "child"))
            )
        other_parent = (
            index.get(node.other_parent_node_id) if node.other_parent_node_id else None
        )
        if other_parent and other_parent.id != node.parent_node_id:
            adjacency[node.id].append(
                (
                    other_parent.id,
                    _gender_relation(other_parent.gender, "father", "mother", "parent"),
                )
            )
            adjacency[other_parent.id].append(
                (node.id, _gender_relation(node.gender, "son", "daughter", "child"))
            )
        spouse = index.get(node.spouse_node_id) if node.spouse_node_id else None
        if spouse:
            adjacency[node.id].append(
                (spouse.id, _gender_relation(spouse.gender, "husband", "wife", "spouse"))
            )
            adjacency[spouse.id].append(
                (node.id, _gender_relation(node.gender, "husband", "wife", "spouse"))
            )
    return adjacency


def relationship_path(
    nodes: list[FamilyNode], start: FamilyNode, targets: set[int]
) -> list[tuple[FamilyNode, str]]:
    """BFS shortest path through parent, child and spouse edges."""

    index = node_index(nodes)
    adjacency = build_adjacency(nodes)
    if start.id in targets:
        return [(start, "self")]
    queue: deque[int] = deque([start.id])
    previous: dict[int, tuple[int, str] | None] = {start.id: None}
    end_id: int | None = None
    while queue:
        current_id = queue.popleft()
        for neighbour_id, relation in adjacency.get(current_id, []):
            if neighbour_id in previous:
                continue
            previous[neighbour_id] = (current_id, relation)
            if neighbour_id in targets:
                end_id = neighbour_id
                queue.clear()
                break
            queue.append(neighbour_id)

    if end_id is None:
        return [(start, "self")]

    # Walk back to collect node ids, then label each hop in the forward
    # direction (the edge into a node determines that node's relation).
    node_ids: list[int] = [end_id]
    cursor = end_id
    while True:
        step = previous.get(cursor)
        if step is None:
            break
        cursor = step[0]
        node_ids.append(cursor)
    node_ids.reverse()

    chain: list[tuple[FamilyNode, str]] = []
    for position, node_id in enumerate(node_ids):
        node = index.get(node_id)
        if node is None:
            continue
        if position == 0:
            chain.append((node, "self"))
        else:
            step = previous.get(node_id)
            label = step[1] if step else "relative"
            chain.append((node, label))
    return chain
