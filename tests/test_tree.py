"""Tests for lineage structure, node detail and household management."""

from __future__ import annotations

from tests.utils import (
    admin_headers,
    auth,
    claim_invite,
    create_invite,
    create_member,
    find_node,
    get_tree,
)


def test_seeded_lineage_preserves_birth_order_twins_and_seniority(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)

    assert [root["full_name"] for root in tree["roots"]] == ["Joseph", "Veronica"]
    assert [branch["node"]["full_name"] for branch in tree["branches"]] == [
        "Alice",
        "Blessing",
        "Christiana",
        "Victoria",
        "Gloria",
        "Moses",
        "Maria",
    ]

    blessing = next(branch for branch in tree["branches"] if branch["node"]["full_name"] == "Blessing")
    assert [child["full_name"] for child in blessing["children"]] == [
        "Ella",
        "Veronica",
        "David",
        "Joseph",
    ]
    gloria = next(branch for branch in tree["branches"] if branch["node"]["full_name"] == "Gloria")
    assert [child["full_name"] for child in gloria["children"]] == [
        "Uriel",
        "Adriel",
        "Anaya",
    ]

    adriel = find_node(tree, "Adriel")
    anaya = find_node(tree, "Anaya")
    uriel = find_node(tree, "Uriel")
    assert adriel["is_twin"] and anaya["is_twin"] and not uriel["is_twin"]
    assert adriel["twin_group"] == anaya["twin_group"] == "gloria-twins"

    expected_seniority = {
        "Ella": 1,
        "David": 3,
        "Eldad": 5,
        "Uriel": 6,
        "Adriel": 7,
        "Anaya": 7,
        "Shalva": 9,
    }
    for name, rank in expected_seniority.items():
        assert find_node(tree, name)["seniority_rank"] == rank
    assert find_node(tree, "Veronica", generation=2)["seniority_rank"] == 2
    assert find_node(tree, "Joseph", generation=2)["seniority_rank"] == 4

    twins = tree["twin_groups"]["gloria-twins"]
    assert set(twins) == {adriel["id"], anaya["id"]}
    assert find_node(tree, "Shalva")["branch_id"] == find_node(tree, "Alice")["id"]
    assert tree["stats"]["total_nodes"] == 18
    assert tree["stats"]["generations"] == 3


def test_node_detail_exposes_relationship_path_and_branch_posts(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    shalva = find_node(tree, "Shalva")

    detail = client.get(f"/api/tree/nodes/{shalva['id']}", headers=auth(admin))
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert [step["full_name"] for step in body["path"]] == ["Shalva", "Alice", "Joseph"]
    assert [step["relation"] for step in body["path"]] == ["self", "mother", "father"]
    assert body["branch"]["full_name"] == "Alice"
    assert body["parents"][0]["full_name"] == "Alice"
    assert body["spouse"] is None

    blessing = find_node(tree, "Blessing")
    blessing_detail = client.get(
        f"/api/tree/nodes/{blessing['id']}", headers=auth(admin)
    ).json()
    assert blessing_detail["spouse"]["full_name"] == "James"
    assert [child["full_name"] for child in blessing_detail["children"]] == [
        "Ella",
        "Veronica",
        "David",
        "Joseph",
    ]
    assert any(
        post["title"] == "The Sunday table never really empties"
        for post in blessing_detail["recent_posts"]
    )

    veronica = find_node(tree, "Veronica", generation=0)
    root_detail = client.get(
        f"/api/tree/nodes/{veronica['id']}", headers=auth(admin)
    ).json()
    assert root_detail["path"][0]["full_name"] == "Veronica"
    assert root_detail["spouse"]["full_name"] == "Joseph"


def test_member_can_manage_own_household_but_not_ancestors(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.household@example.com"
    )
    alice = find_node(tree, "Alice")
    joseph = find_node(tree, "Joseph", generation=0)
    blessing = find_node(tree, "Blessing")

    note = client.patch(
        f"/api/tree/nodes/{alice['id']}",
        json={"notes": "Keeper of the Shalva branch stories."},
        headers=auth(alice_token),
    )
    assert note.status_code == 200, note.text
    assert note.json()["node"]["notes"] == "Keeper of the Shalva branch stories."

    forbidden = client.patch(
        f"/api/tree/nodes/{joseph['id']}",
        json={"notes": "Not allowed"},
        headers=auth(alice_token),
    )
    assert forbidden.status_code == 403

    lineage_field = client.patch(
        f"/api/tree/nodes/{alice['id']}",
        json={"birth_order": 2},
        headers=auth(alice_token),
    )
    assert lineage_field.status_code == 403

    child = client.post(
        f"/api/tree/nodes/{alice['id']}/children",
        json={"full_name": "Little Branch", "gender": "female", "notes": "New arrival."},
        headers=auth(alice_token),
    )
    assert child.status_code == 201, child.text
    child_body = child.json()
    assert child_body["node"]["parent_node_id"] == alice["id"]
    assert child_body["node"]["generation"] == 2
    assert child_body["node"]["managed_by_parent_id"] == alice["id"]
    assert child_body["node"]["seniority_rank"] == 10
    child_id = child_body["node"]["id"]

    wrong_parent = client.post(
        f"/api/tree/nodes/{blessing['id']}/children",
        json={"full_name": "Not My Child", "gender": "male"},
        headers=auth(alice_token),
    )
    assert wrong_parent.status_code == 403

    # Members may invite into their own branch (descendants only).
    allowed_invite = client.post(
        "/api/verification/invites",
        json={"family_node_id": child_id},
        headers=auth(alice_token),
    )
    assert allowed_invite.status_code == 201, allowed_invite.text

    ancestor_invite = client.post(
        "/api/verification/invites",
        json={"family_node_id": joseph["id"]},
        headers=auth(alice_token),
    )
    assert ancestor_invite.status_code == 403

    sibling_invite = client.post(
        "/api/verification/invites",
        json={"family_node_id": blessing["id"]},
        headers=auth(alice_token),
    )
    assert sibling_invite.status_code == 403

    # A node referenced by invitation history cannot be deleted.
    blocked_delete = client.delete(
        f"/api/tree/nodes/{child_id}", headers=auth(alice_token)
    )
    assert blocked_delete.status_code == 409

    temporary = client.post(
        f"/api/tree/nodes/{alice['id']}/children",
        json={"full_name": "Temporary Child", "gender": "other"},
        headers=auth(alice_token),
    )
    assert temporary.status_code == 201
    temporary_id = temporary.json()["node"]["id"]
    deleted = client.delete(
        f"/api/tree/nodes/{temporary_id}", headers=auth(alice_token)
    )
    assert deleted.status_code == 200, deleted.text

    # Admin can adjust lineage metadata.
    admin_update = client.patch(
        f"/api/tree/nodes/{find_node(tree, 'Shalva')['id']}",
        json={"birth_order": 2, "notes": "Admin lineage correction."},
        headers=auth(admin),
    )
    assert admin_update.status_code == 200, admin_update.text
    assert admin_update.json()["node"]["birth_order"] == 2


def test_parent_cannot_edit_a_child_who_has_claimed_their_own_record(client):
    admin = admin_headers(client)
    tree = get_tree(client, admin)
    alice_token, _ = create_member(
        client, admin, tree, "Alice", email="alice.parent@example.com"
    )
    shalva = find_node(tree, "Shalva")
    invite = create_invite(client, admin, shalva["id"])
    claimed = claim_invite(
        client,
        invite["token"],
        email="shalva@example.com",
        full_name="Shalva",
    )
    assert claimed.status_code == 201, claimed.text

    blocked = client.patch(
        f"/api/tree/nodes/{shalva['id']}",
        json={"notes": "A parent editing an adult child's record."},
        headers=auth(alice_token),
    )
    assert blocked.status_code == 403
