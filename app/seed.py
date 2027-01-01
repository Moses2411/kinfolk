"""Idempotent database seeding for the Joseph Edache Family graph.

Run manually with::

    python -m app.seed

The FastAPI lifespan also calls :func:`seed_if_empty` so a brand-new database
is ready on first boot.
"""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.config import Settings, get_settings
from app.models import (
    FamilyFollow,
    FamilyNode,
    FamilyPost,
    FamilyTree,
    FamilyVisibility,
    PostCategory,
    PostVisibility,
    StoryComment,
    StoryReaction,
    User,
    UserRole,
    UserStatus,
)
from app.timeutils import utcnow

logger = logging.getLogger("kinfolk.seed")

# ---------------------------------------------------------------------------
# Family structure.  Generation 1 is in strict birth order; grandchildren
# carry the global seniority ranking called out in the family brief.
# ---------------------------------------------------------------------------
GEN_ONE: list[dict] = [
    {"name": "Alice", "gender": "female", "birth_order": 1, "spouse": "Emmanuel"},
    {"name": "Blessing", "gender": "female", "birth_order": 2, "spouse": "James"},
    {"name": "Christiana", "gender": "female", "birth_order": 3, "spouse": None},
    {"name": "Victoria", "gender": "female", "birth_order": 4, "spouse": "Davies"},
    {"name": "Gloria", "gender": "female", "birth_order": 5, "spouse": "Femi"},
    {"name": "Moses", "gender": "male", "birth_order": 6, "spouse": None},
    {"name": "Maria", "gender": "female", "birth_order": 7, "spouse": None},
]

GEN_TWO: list[dict] = [
    {
        "name": "Ella",
        "parent": "Blessing",
        "gender": "female",
        "birth_order": 1,
        "seniority": 1,
    },
    {
        "name": "Veronica",
        "parent": "Blessing",
        "gender": "female",
        "birth_order": 2,
        "seniority": 2,
    },
    {
        "name": "David",
        "parent": "Blessing",
        "gender": "male",
        "birth_order": 3,
        "seniority": 3,
    },
    {
        "name": "Joseph",
        "parent": "Blessing",
        "gender": "male",
        "birth_order": 4,
        "seniority": 4,
    },
    {
        "name": "Eldad",
        "parent": "Victoria",
        "gender": "male",
        "birth_order": 1,
        "seniority": 5,
    },
    {
        "name": "Uriel",
        "parent": "Gloria",
        "gender": "male",
        "birth_order": 1,
        "seniority": 6,
    },
    {
        "name": "Adriel",
        "parent": "Gloria",
        "gender": "male",
        "birth_order": 2,
        "seniority": 7,
        "is_twin": True,
        "twin_group": "gloria-twins",
    },
    {
        "name": "Anaya",
        "parent": "Gloria",
        "gender": "female",
        "birth_order": 3,
        "seniority": 7,
        "is_twin": True,
        "twin_group": "gloria-twins",
    },
    {
        "name": "Shalva",
        "parent": "Alice",
        "gender": "female",
        "birth_order": 1,
        "seniority": 9,
    },
]

SEED_POSTS = [
    {
        "title": "Welcome to our family tree",
        "category": PostCategory.UPDATE,
        "branch": None,
        "days_ago": 9,
        "body": (
            "This is our private corner of the internet — a place to keep the "
            "names, faces, milestones and stories that make the Joseph Edache Family ours. "
            "Pull up a chair, add a memory, and help us keep the record warm."
        ),
    },
    {
        "title": "The Sunday table never really empties",
        "category": PostCategory.MEMORY,
        "branch": "Blessing",
        "days_ago": 4,
        "body": (
            "Some things are inherited without being written down: the extra "
            "plate, the loud laughter, the way everyone squeezes in. Share a "
            "favourite table story below — the next generation is listening."
        ),
    },
    {
        "title": "A shared birthday for Adriel & Anaya",
        "category": PostCategory.BIRTHDAY,
        "branch": "Gloria",
        "days_ago": 1,
        "body": (
            "Two names, one birthday, and twice the joy. Leave a birthday note "
            "for the twins and let them know how loved they are."
        ),
    },
]


PUBLIC_HOUSES: list[dict] = [
    {
        "name": "The Okonkwo Lineage",
        "slug": "okonkwo-lineage",
        "hometown": "Enugu, Nigeria",
        "founded_year": 1743,
        "depth": 7,
        "theme": "ochre",
        "featured": True,
        "motto": "A root never travels alone.",
        "origin_story": (
            "The Okonkwo story begins with a drum-maker and a market trader who "
            "settled at the edge of Enugu and made their home a place where no "
            "traveller left hungry. Seven generations later, the family still "
            "measures wealth in people, in stories, and in the pot that is always "
            "large enough for one more."
        ),
        "roots": ("Chukwuemeka", "Ngozi"),
        "branches": [
            {"name": "Adaeze", "spouse": "Ifeanyi", "children": ["Kelechi", "Chiamaka", "Somto"]},
            {"name": "Chinedu", "spouse": "Amara", "children": ["Nnamdi", "Ezinne"], "twins": True},
            {"name": "Nkiru", "spouse": "Obiora", "children": ["Uzoma", "Chioma", "Ikenna"]},
            {"name": "Oluchi", "spouse": "Emeka", "children": ["Ada", "Obi"]},
        ],
        "deep_names": ["Nneka", "Chidi", "Ifeoma", "Odera"],
        "stories": [
            {
                "title": "The drum that called everyone home",
                "category": "memory",
                "days_ago": 12,
                "body": (
                    "The old talking drum was never kept for ceremonies alone. "
                    "When its rhythm crossed the compound, doors opened and the "
                    "road filled with family. Four generations later, its skin is "
                    "worn thin — but the call still means the same thing: come home."
                ),
            },
            {
                "title": "Four markets, one family name",
                "category": "milestone",
                "days_ago": 36,
                "body": (
                    "From the first stall in Ogbete to the little shop the youngest "
                    "cousins run today, the family name has travelled with every "
                    "ledger and every welcome. This month the family archive received "
                    "its first handwritten market record from 1911."
                ),
            },
            {
                "title": "A pot that has never been empty",
                "category": "update",
                "days_ago": 58,
                "body": (
                    "Sunday lunch now happens in three cities at once. The same "
                    "soup is cooked, the same story is argued over, and someone "
                    "always calls the eldest aunt to ask whether the water is enough."
                ),
            },
        ],
    },
    {
        "name": "The Álvarez–Reyes House",
        "slug": "alvarez-reyes-house",
        "hometown": "Sevilla, Spain",
        "founded_year": 1689,
        "depth": 8,
        "theme": "terracotta",
        "featured": True,
        "motto": "La memoria es hogar.",
        "origin_story": (
            "A house built around a courtyard, a lemon tree, and the belief that "
            "memory is a form of shelter. The Álvarez and Reyes families joined "
            "through a marriage that merged two workshops and two stubborn "
            "traditions of making. Eight generations later, the courtyard is still "
            "the first place the family gathers."
        ),
        "roots": ("Diego", "Isabel"),
        "branches": [
            {"name": "Lucía", "spouse": "Tomás", "children": ["Inés", "Rafael", "Paloma"]},
            {"name": "Mateo", "spouse": "Clara", "children": ["Sofía", "Álvaro"], "twins": True},
            {"name": "Beatriz", "spouse": "Hugo", "children": ["Carmen", "Diego"]},
            {"name": "Rafael", "spouse": "Ana", "children": ["Lucía", "Pablo", "Elena"]},
            {"name": "Elena", "spouse": "Marco", "children": ["Nico"]},
        ],
        "deep_names": ["Mercedes", "Joaquín", "Amalia", "Sergio", "Pilar"],
        "stories": [
            {
                "title": "The azulejo by the kitchen door",
                "category": "memory",
                "days_ago": 8,
                "body": (
                    "One blue tile by the kitchen door carries a thumbprint from "
                    "the grandmother who fired it. Nobody remembers her face in "
                    "photographs, but everyone remembers the exact blue of that tile."
                ),
            },
            {
                "title": "A letter from across the Atlantic",
                "category": "milestone",
                "days_ago": 27,
                "body": (
                    "A bundle of letters from cousins who left for Argentina in "
                    "1923 arrived this spring. The family has begun transcribing "
                    "them, one page a week, so that the journey back is as well "
                    "documented as the journey out."
                ),
            },
            {
                "title": "Sunday arroz, five generations deep",
                "category": "update",
                "days_ago": 49,
                "body": (
                    "The rice is still measured by the same small cup. The kitchen "
                    "is louder now, full of children who argue about who gets the "
                    "crust at the bottom of the pan."
                ),
            },
        ],
    },
    {
        "name": "The Sinclair–Buchan Lineage",
        "slug": "sinclair-buchan",
        "hometown": "Edinburgh, Scotland",
        "founded_year": 1812,
        "depth": 5,
        "theme": "midnight",
        "featured": False,
        "motto": "We keep the fire.",
        "origin_story": (
            "Two families met along the stone streets of Edinburgh: one kept "
            "ledgers for the harbour, the other kept stories for anyone who would "
            "sit still. The house they made together is remembered for one rule — "
            "whoever arrives coldest gets the chair closest to the fire."
        ),
        "roots": ("Ewan", "Margaret"),
        "branches": [
            {"name": "Fiona", "spouse": "Alasdair", "children": ["Isla", "Callum"]},
            {"name": "Callum", "spouse": "Mairi", "children": ["Rowan", "Eilidh", "Struan"]},
            {"name": "Isla", "spouse": "Hamish", "children": ["Fraser"]},
            {"name": "Rowan", "spouse": "Elspeth", "children": ["Skye", "Angus"], "twins": True},
        ],
        "deep_names": ["Hamish", "Ailsa"],
        "stories": [
            {
                "title": "The fire at the old house",
                "category": "memory",
                "days_ago": 15,
                "body": (
                    "The photograph is blurred, but the story is sharp: a winter "
                    "night, a power cut, and every neighbour crowded into the front "
                    "room. The fire was never only for warmth. It was a reason to "
                    "bring people in."
                ),
            },
            {
                "title": "A name on the harbour wall",
                "category": "milestone",
                "days_ago": 41,
                "body": (
                    "A great-grandfather's name was found carved into a stone by "
                    "the old harbour. The family went to see it together, armed with "
                    "flasks of tea and a camera that refused to work in the wind."
                ),
            },
            {
                "title": "The hill walk in first snow",
                "category": "update",
                "days_ago": 63,
                "body": (
                    "Every year the family climbs the same hill on the first snow. "
                    "The youngest complain, the eldest set the pace, and everyone "
                    "pretends not to be moved when the city appears below."
                ),
            },
        ],
    },
    {
        "name": "The Tanaka–Mori Family",
        "slug": "tanaka-mori",
        "hometown": "Kyoto, Japan",
        "founded_year": 1868,
        "depth": 6,
        "theme": "rose",
        "featured": False,
        "motto": "The branch remembers the root.",
        "origin_story": (
            "The Tanaka and Mori families were joined by a marriage between a "
            "ceramicist and a gardener. Their house has always been a workshop of "
            "small, patient things: a bowl mended in gold, a garden pruned by "
            "memory, a name spoken softly across the table."
        ),
        "roots": ("Haruki", "Yuki"),
        "branches": [
            {"name": "Aiko", "spouse": "Kenji", "children": ["Mio", "Sora"]},
            {"name": "Kenji", "spouse": "Emi", "children": ["Ren", "Hana", "Yuto"]},
            {"name": "Mei", "spouse": "Takeshi", "children": ["Aoi"]},
            {"name": "Ren", "spouse": "Naomi", "children": ["Kaito", "Yui"], "twins": True},
        ],
        "deep_names": ["Hideo", "Mika", "Taro"],
        "stories": [
            {
                "title": "The tea bowl that survived the move",
                "category": "memory",
                "days_ago": 6,
                "body": (
                    "The bowl is older than the house. It crossed the city wrapped "
                    "in a winter coat and arrived with one hairline crack, which was "
                    "repaired with gold. The family calls it the first member of the "
                    "household to arrive."
                ),
            },
            {
                "title": "A thousand paper cranes for the new year",
                "category": "milestone",
                "days_ago": 22,
                "body": (
                    "The children decided the new year needed a thousand cranes. "
                    "They finished on the last evening of December, with the table "
                    "covered in bright paper and three generations folding together."
                ),
            },
            {
                "title": "The garden remembers the hands",
                "category": "update",
                "days_ago": 45,
                "body": (
                    "The maple by the gate was planted by a great-grandmother who "
                    "kept a diary of the weather. This autumn it turned the exact "
                    "shade she once described as 'the colour of a remembered promise'."
                ),
            },
        ],
    },
    {
        "name": "The Mwangi Heritage",
        "slug": "mwangi-heritage",
        "hometown": "Nairobi, Kenya",
        "founded_year": 1904,
        "depth": 5,
        "theme": "olive",
        "featured": False,
        "motto": "Harvest what we share.",
        "origin_story": (
            "The Mwangi family began on a smallholding outside Nairobi, where the "
            "first harvest was shared with neighbours before it was counted. The "
            "family still keeps a ledger of who helped at harvest, not to collect "
            "debts, but to remember who stood beside them."
        ),
        "roots": ("Kamau", "Wanjiru"),
        "branches": [
            {"name": "Njeri", "spouse": "Otieno", "children": ["Amani", "Zuri"]},
            {"name": "Kiptoo", "spouse": "Wambui", "children": ["Kito", "Nia"]},
            {"name": "Amani", "spouse": "Baraka", "children": ["Sanaa"]},
            {"name": "Zola", "spouse": "Juma", "children": ["Tumaini", "Jabari"], "twins": True},
        ],
        "deep_names": ["Malaika", "Kendi"],
        "stories": [
            {
                "title": "The acacia where the stories were told",
                "category": "memory",
                "days_ago": 19,
                "body": (
                    "Before there were photographs, there was the acacia. The eldest "
                    "would sit beneath it and tell the children where the family came "
                    "from. When the tree was damaged in a storm, the family planted "
                    "three saplings from its seed."
                ),
            },
            {
                "title": "Harvest day, then and now",
                "category": "milestone",
                "days_ago": 33,
                "body": (
                    "The harvest ledger has a new page. This year, for the first "
                    "time, every branch of the family sent someone to help. The last "
                    "entry reads: 'We counted the people before the sacks.'"
                ),
            },
            {
                "title": "A letter to the ones still to come",
                "category": "update",
                "days_ago": 57,
                "body": (
                    "The youngest cousins wrote a letter to be opened in twenty "
                    "years. It lists their favourite foods, the songs they are "
                    "learning, and the one rule they hope the family never forgets."
                ),
            },
        ],
    },
    {
        "name": "The Ionescu Family",
        "slug": "ionescu-family",
        "hometown": "Brașov, Romania",
        "founded_year": 1777,
        "depth": 6,
        "theme": "plum",
        "featured": False,
        "motto": "Stories outlive stone.",
        "origin_story": (
            "In a mountain town of carved doorways and long winters, the Ionescu "
            "family kept letters the way other families kept silver. The house has "
            "moved, burned, and been rebuilt, but the trunk of letters has always "
            "travelled first."
        ),
        "roots": ("Andrei", "Ileana"),
        "branches": [
            {"name": "Sorina", "spouse": "Radu", "children": ["Mirela", "Vlad"]},
            {"name": "Radu", "spouse": "Corina", "children": ["Anca", "Doru", "Simona"]},
            {"name": "Mirela", "spouse": "Lucian", "children": ["Irina"]},
            {"name": "Vlad", "spouse": "Oana", "children": ["Matei", "Teodora"], "twins": True},
        ],
        "deep_names": ["Emil", "Roxana", "Dan"],
        "stories": [
            {
                "title": "The trunk of letters from Brașov",
                "category": "memory",
                "days_ago": 10,
                "body": (
                    "The letters are tied with faded ribbon and written in three "
                    "alphabets. The family is translating them one by one, learning "
                    "as much from the crossings-out as from the sentences that "
                    "survived."
                ),
            },
            {
                "title": "A mountain road and a borrowed violin",
                "category": "milestone",
                "days_ago": 29,
                "body": (
                    "A great-grandfather walked a mountain road with a borrowed "
                    "violin to play at a wedding. The violin returned years later, "
                    "and this month it was played again at another family wedding."
                ),
            },
            {
                "title": "The recipe written on the back of a map",
                "category": "update",
                "days_ago": 52,
                "body": (
                    "The recipe for the plum dumplings was written on the back of a "
                    "map, which means every generation has had to unfold a journey "
                    "before it could cook dinner."
                ),
            },
        ],
    },
]

ARCHIVE_VOICES = [
    {
        "name": "Ada Nwosu",
        "email": "ada@archive.kinfolk.app",
        "hometown": "Enugu, Nigeria",
        "bio": "Keeper of names, listener of old stories.",
    },
    {
        "name": "Mateo Vela",
        "email": "mateo@archive.kinfolk.app",
        "hometown": "Sevilla, Spain",
        "bio": "Collects family recipes and questionable historical facts.",
    },
    {
        "name": "Kenji Sato",
        "email": "kenji@archive.kinfolk.app",
        "hometown": "Kyoto, Japan",
        "bio": "Photographs empty rooms before they are filled again.",
    },
    {
        "name": "Zola Mbeki",
        "email": "zola@archive.kinfolk.app",
        "hometown": "Nairobi, Kenya",
        "bio": "Archivist of harvests, letters and small wonders.",
    },
    {
        "name": "Elena Rossi",
        "email": "elena@archive.kinfolk.app",
        "hometown": "Brașov, Romania",
        "bio": "Reads family trees like novels.",
    },
]

COMMENT_VOICES = [
    "This is the kind of story that keeps a family close.",
    "I felt the room around me while reading this.",
    "Every house should have a keeper like this.",
    "The details are everything — thank you for writing them down.",
    "A beautiful reminder that memory is a shared inheritance.",
]


def _ensure_archive_voice(
    db: Session,
    *,
    name: str,
    email: str,
    hometown: str | None,
    bio: str | None,
) -> User:
    existing = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
    if existing is not None:
        if email.lower() == "archive@kinfolk.app":
            existing.full_name = "KinFolk Archive"
        return existing
    user = User(
        email=email.lower(),
        full_name=name,
        password_hash=hash_password(secrets.token_urlsafe(32)),
        role=UserRole.EXPLORER,
        status=UserStatus.ACTIVE,
        is_verified=False,
        hometown=hometown,
        bio=bio,
    )
    db.add(user)
    db.flush()
    return user


def _seed_public_house(
    db: Session,
    spec: dict,
    archive: User,
    explorers: list[User],
    house_index: int,
) -> FamilyTree:
    tree = db.scalar(select(FamilyTree).where(FamilyTree.slug == spec["slug"]))
    if tree is None:
        tree = FamilyTree(
            name=spec["name"],
            slug=spec["slug"],
            created_at=utcnow() - timedelta(days=24 + house_index * 11),
        )
        db.add(tree)
        db.flush()
    tree.name = spec["name"]
    tree.hometown = spec["hometown"]
    tree.founded_year = spec["founded_year"]
    tree.motto = spec["motto"]
    tree.origin_story = spec["origin_story"]
    tree.description = spec["origin_story"][:280]
    tree.visibility = FamilyVisibility.PUBLIC
    tree.cover_theme = spec["theme"]
    tree.is_featured = bool(spec["featured"])
    db.flush()

    father_name, mother_name = spec["roots"]
    father = _upsert_node(
        db,
        tree,
        name=father_name,
        gender="male",
        generation=0,
        birth_order=1,
        notes=f"Co-founder of the house in {spec['hometown']}.",
    )
    mother = _upsert_node(
        db,
        tree,
        name=mother_name,
        gender="female",
        generation=0,
        birth_order=2,
        spouse_node=father,
        notes=f"Co-founder of the house in {spec['hometown']}.",
    )
    father.spouse_node_id = mother.id
    father.spouse_name = mother.full_name
    mother.spouse_name = father.full_name
    father.birth_year = spec["founded_year"] - 30
    mother.birth_year = spec["founded_year"] - 27
    father.death_year = father.birth_year + 74
    mother.death_year = mother.birth_year + 77
    db.flush()

    seniority = 1
    first_line_child: FamilyNode | None = None
    branch_nodes: list[FamilyNode] = []
    for branch_index, branch in enumerate(spec["branches"]):
        branch_node = _upsert_node(
            db,
            tree,
            name=branch["name"],
            gender="female" if branch_index % 2 == 0 else "male",
            generation=1,
            birth_order=branch_index + 1,
            parent=father,
            other_parent=mother,
            spouse_name=branch["spouse"],
            managed_by=father,
        )
        branch_node.birth_year = spec["founded_year"] + 2 + branch_index * 2
        branch_nodes.append(branch_node)
        children = branch["children"]
        has_twins = bool(branch.get("twins"))
        twin_group = f"{spec['slug']}-twins-{branch_index}" if has_twins else None
        for child_index, child_name in enumerate(children):
            is_twin = has_twins and child_index >= len(children) - 2
            rank = seniority
            if not is_twin:
                seniority += 1
            elif child_index == len(children) - 1:
                seniority += 1
            child = _upsert_node(
                db,
                tree,
                name=child_name,
                gender="female" if (child_index + house_index) % 2 == 0 else "male",
                generation=2,
                birth_order=child_index + 1,
                parent=branch_node,
                seniority=rank,
                is_twin=is_twin,
                twin_group=twin_group,
                managed_by=branch_node,
            )
            child.birth_year = spec["founded_year"] + 29 + branch_index * 2 + child_index * 3
            if child.birth_year < 1950:
                child.death_year = child.birth_year + 72
            if first_line_child is None:
                first_line_child = child
    db.flush()

    current = first_line_child
    for generation in range(3, spec["depth"]):
        if current is None:
            break
        name = spec["deep_names"][(generation - 3) % len(spec["deep_names"])]
        current = _upsert_node(
            db,
            tree,
            name=name,
            gender="female" if generation % 2 == 0 else "male",
            generation=generation,
            birth_order=1,
            parent=current,
            managed_by=current,
        )
        current.birth_year = (
            spec["founded_year"] + 29 + generation * 24 + house_index
        )
        if current.birth_year < 1950:
            current.death_year = current.birth_year + 70
    db.flush()

    stories: list[FamilyPost] = []
    for story_index, story in enumerate(spec["stories"]):
        existing = db.scalar(
            select(FamilyPost).where(
                FamilyPost.tree_id == tree.id, FamilyPost.title == story["title"]
            )
        )
        if existing is None:
            existing = FamilyPost(
                tree_id=tree.id,
                author_user_id=archive.id,
                author=archive,
                branch_node_id=branch_nodes[story_index % len(branch_nodes)].id,
                branch_node=branch_nodes[story_index % len(branch_nodes)],
                category=PostCategory(story["category"]),
                visibility=PostVisibility.PUBLIC,
                title=story["title"],
                body=story["body"],
                created_at=utcnow() - timedelta(days=story["days_ago"]),
            )
            db.add(existing)
            db.flush()
        stories.append(existing)

    def follow(user: User) -> None:
        exists = db.scalar(
            select(FamilyFollow.id).where(
                FamilyFollow.tree_id == tree.id, FamilyFollow.user_id == user.id
            )
        )
        if exists is None:
            db.add(FamilyFollow(tree_id=tree.id, user_id=user.id))

    follow(archive)
    for explorer_index, explorer in enumerate(explorers):
        if explorer_index < 2 + (house_index % 3):
            follow(explorer)

    for story_index, story in enumerate(stories):
        for explorer_index, explorer in enumerate(explorers):
            if (house_index + story_index + explorer_index) % 2 == 0:
                exists = db.scalar(
                    select(StoryReaction.id).where(
                        StoryReaction.post_id == story.id,
                        StoryReaction.user_id == explorer.id,
                    )
                )
                if exists is None:
                    db.add(StoryReaction(post_id=story.id, user_id=explorer.id))
        if story_index < 2:
            commenter = explorers[(house_index + story_index) % len(explorers)]
            body = COMMENT_VOICES[(house_index + story_index) % len(COMMENT_VOICES)]
            exists = db.scalar(
                select(StoryComment.id).where(
                    StoryComment.post_id == story.id,
                    StoryComment.user_id == commenter.id,
                    StoryComment.body == body,
                )
            )
            if exists is None:
                db.add(
                    StoryComment(
                        post_id=story.id,
                        user_id=commenter.id,
                        body=body,
                    )
                )
    db.commit()
    return tree


def seed_public_houses(db: Session) -> int:
    archive = _ensure_archive_voice(
        db,
        name="KinFolk Archive",
        email="archive@kinfolk.app",
        hometown="The open road",
        bio="Keeper of public house stories and the small details that survive.",
    )
    explorers = [
        _ensure_archive_voice(
            db,
            name=voice["name"],
            email=voice["email"],
            hometown=voice["hometown"],
            bio=voice["bio"],
        )
        for voice in ARCHIVE_VOICES
    ]
    for index, spec in enumerate(PUBLIC_HOUSES):
        _seed_public_house(db, spec, archive, explorers, index)
    return len(PUBLIC_HOUSES)


def _find_node(
    db: Session,
    tree_id: int,
    name: str,
    generation: int,
    parent: FamilyNode | None,
) -> FamilyNode | None:
    """Disambiguate repeated names such as root Joseph / grandchild Joseph.

    The composite key (name, generation, parent) is stable across reruns and
    avoids the seed ever collapsing a grandchild onto a root (or vice versa).
    """

    return db.scalar(
        select(FamilyNode).where(
            FamilyNode.tree_id == tree_id,
            FamilyNode.full_name == name,
            FamilyNode.generation == generation,
            FamilyNode.parent_node_id == (parent.id if parent else None),
        )
    )


def _upsert_node(
    db: Session,
    tree: FamilyTree,
    *,
    name: str,
    gender: str,
    generation: int,
    birth_order: int,
    parent: FamilyNode | None = None,
    other_parent: FamilyNode | None = None,
    spouse_node: FamilyNode | None = None,
    spouse_name: str | None = None,
    seniority: int | None = None,
    is_twin: bool = False,
    twin_group: str | None = None,
    managed_by: FamilyNode | None = None,
    notes: str | None = None,
) -> FamilyNode:
    node = _find_node(db, tree.id, name, generation, parent)
    created = node is None
    if node is None:
        node = FamilyNode(tree_id=tree.id, full_name=name)
        db.add(node)
    node.gender = gender
    node.generation = generation
    node.birth_order = birth_order
    node.parent_node_id = parent.id if parent else None
    node.other_parent_node_id = other_parent.id if other_parent else None
    node.spouse_node_id = spouse_node.id if spouse_node else None
    node.spouse_name = spouse_name
    node.seniority_rank = seniority
    node.is_twin = is_twin
    node.twin_group = twin_group
    node.managed_by_parent_id = managed_by.id if managed_by else None
    if created and notes:
        node.notes = notes
    elif not node.notes and notes:
        node.notes = notes
    db.flush()
    return node


def seed_database(
    db: Session,
    settings: Settings | None = None,
    *,
    include_public_houses: bool = True,
) -> dict[str, int]:
    """Create (or repair) the complete seed graph.  Safe to run repeatedly.

    ``include_public_houses`` lets the test suite seed the private Joseph
    Edache Family graph without paying for the six public demonstration houses
    on every test.
    """

    settings = settings or get_settings()

    # The default family was previously seeded under the legacy slug
    # "mcf-family".  Rename that record in place so existing installs adopt the
    # Joseph Edache Family name without creating a duplicate tree.
    tree = db.scalar(
        select(FamilyTree).where(
            FamilyTree.slug.in_([settings.family_tree_slug, "mcf-family"])
        )
    )
    if tree is None:
        tree = FamilyTree(
            name=settings.family_tree_name,
            slug=settings.family_tree_slug,
            description=settings.family_tree_description,
        )
        db.add(tree)
        db.flush()
    else:
        tree.name = settings.family_tree_name
        tree.slug = settings.family_tree_slug
        tree.description = settings.family_tree_description
        db.flush()

    # Roots ---------------------------------------------------------------
    joseph = _upsert_node(
        db,
        tree,
        name="Joseph",
        gender="male",
        generation=0,
        birth_order=1,
        notes="Patriarch — keeper of the Sunday table and the family stories.",
    )
    veronica = _upsert_node(
        db,
        tree,
        name="Veronica",
        gender="female",
        generation=0,
        birth_order=2,
        spouse_node=joseph,
        notes="Matriarch — the warm centre of this family and its memory.",
    )
    joseph.spouse_node_id = veronica.id
    db.flush()

    # Generation 1 --------------------------------------------------------
    gen_one: dict[str, FamilyNode] = {}
    for item in GEN_ONE:
        gen_one[item["name"]] = _upsert_node(
            db,
            tree,
            name=item["name"],
            gender=item["gender"],
            generation=1,
            birth_order=item["birth_order"],
            parent=joseph,
            other_parent=veronica,
            spouse_name=item["spouse"],
        )

    # Generation 2 --------------------------------------------------------
    for item in GEN_TWO:
        parent = gen_one[item["parent"]]
        _upsert_node(
            db,
            tree,
            name=item["name"],
            gender=item["gender"],
            generation=2,
            birth_order=item["birth_order"],
            parent=parent,
            seniority=item["seniority"],
            is_twin=item.get("is_twin", False),
            twin_group=item.get("twin_group"),
            managed_by=parent,
        )

    # Founder account -----------------------------------------------------
    admin_email = str(settings.admin_email).lower()
    admin = db.scalar(select(User).where(func.lower(User.email) == admin_email))
    if admin is None and admin_email != "moses@mcfamily.app":
        # Seamless rename for databases created before the family name change.
        legacy_admin = db.scalar(
            select(User).where(func.lower(User.email) == "moses@mcfamily.app")
        )
        if legacy_admin is not None:
            legacy_admin.email = admin_email
            admin = legacy_admin
    admin_created = False
    if admin is None:
        admin = User(
            email=admin_email,
            full_name=settings.admin_full_name,
            password_hash=hash_password(settings.admin_password),
            role=UserRole.TREE_ADMIN,
            status=UserStatus.ACTIVE,
            is_verified=True,
            family_node_id=gen_one["Moses"].id,
        )
        db.add(admin)
        db.flush()
        admin_created = True
    from app.membership import add_membership

    if not any(item.tree_id == tree.id for item in admin.memberships):
        add_membership(
            db, admin, gen_one["Moses"], UserRole.TREE_ADMIN, tree=tree
        )
    # The seeded founder is also the initial platform moderator. This is an
    # upgrade path for existing databases where the column was just added.
    if not admin.is_platform_admin:
        admin.is_platform_admin = True

    # Welcome posts -------------------------------------------------------
    posts_created = 0
    for item in SEED_POSTS:
        existing = db.scalar(
            select(FamilyPost).where(
                FamilyPost.tree_id == tree.id, FamilyPost.title == item["title"]
            )
        )
        if existing:
            continue
        branch = gen_one.get(item["branch"]) if item["branch"] else None
        db.add(
            FamilyPost(
                tree_id=tree.id,
                author_user_id=admin.id,
                branch_node_id=branch.id if branch else None,
                category=item["category"],
                title=item["title"],
                body=item["body"],
                created_at=utcnow() - timedelta(days=item["days_ago"]),
            )
        )
        posts_created += 1

    db.commit()

    public_houses = seed_public_houses(db) if include_public_houses else 0

    report = {
        "tree_id": tree.id,
        "nodes": len(GEN_ONE) + len(GEN_TWO) + 2,
        "posts_created": posts_created,
        "admin_created": int(admin_created),
        "public_houses": public_houses,
    }
    logger.info(
        "Family seed ready (tree=%s, nodes=%s, new posts=%s, admin created=%s, public houses=%s)",
        tree.id,
        report["nodes"],
        posts_created,
        admin_created,
        public_houses,
    )
    return report


def seed_if_empty(db: Session, settings: Settings | None = None) -> dict[str, int] | None:
    """Seed only when the database has no family tree yet."""

    settings = settings or get_settings()
    existing = db.scalar(select(func.count(FamilyTree.id)))
    if existing:
        return None
    return seed_database(db, settings)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    from app.database import SessionLocal, init_db

    init_db()
    with SessionLocal() as db:
        report = seed_database(db)
    print("Seed complete:", report)
    settings = get_settings()
    print(f"Admin login: {settings.admin_email} / {settings.admin_password}")


if __name__ == "__main__":
    main()
