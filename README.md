# KinFolk — Family Heritage Network

A private family heritage tree **and** a public social platform for genealogies, anchored by the seeded **Joseph Edache Family**. KinFolk brings together a living 3D family constellation, a photo-first social feed with likes and comments, member profile pictures, a public **Heritage Atlas** of remarkable family houses, and a strict kinship gate that keeps outsiders out of private trees.

Built with **FastAPI · PostgreSQL / SQLite · SQLAlchemy 2 · Pydantic v2 · Pillow · React + TypeScript + Vite PWA**.

---

## Quick start

### One command with Docker (PostgreSQL)

```bash
cp .env.example .env
# Strongly recommended: set a fresh JWT_SECRET_KEY and ADMIN_PASSWORD in .env
docker compose up --build
```

Open **http://localhost:8000**. PostgreSQL data and uploaded photographs persist in named volumes (`family_postgres`, `family_uploads`).

**Default founder credentials**

| Field | Value |
| --- | --- |
| Email | `moses@kinfolk.app` |
| Password | `Heritage#Moses2024` |
| Role | `tree_admin` |

> These credentials are documented for local evaluation. Change them in `.env` before the first production boot. The seed only applies `ADMIN_PASSWORD` when creating the account; it never overwrites an existing password.

### Local development (SQLite, zero infrastructure)

```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
copy .env.example .env        # Windows
# cp .env.example .env        # macOS / Linux

python -m uvicorn app.main:app --reload
```

Open **http://127.0.0.1:8000**. The default `DATABASE_URL=sqlite:///./family.db` works immediately; startup creates and seeds the database. Uploaded photographs are stored under `./uploads` (override with `UPLOAD_DIR`). To start over, stop the server and delete `family.db*` and `uploads/`.

The web app is a **React + Vite** SPA served from `frontend/dist`. For local development you can either build it once:

```bash
cd frontend
npm install
npm run build        # outputs frontend/dist, served by FastAPI
cd ..
python -m uvicorn app.main:app --reload
```

…or run the Vite dev server (hot reload) alongside the API, which proxies `/api` to `:8000`:

```bash
python -m uvicorn app.main:app --reload   # terminal 1
cd frontend && npm install && npm run dev # terminal 2 → http://localhost:5173
```

Useful URLs: `/` (app), `/docs` (OpenAPI), `/api/health`, and `python -m app.seed` (idempotent manual seed).

---

## What is inside

### 1. The 3D Family Constellation

The lineage opens in an interactive **3D constellation** built with real perspective projection, orbit drag, wheel zoom, depth-ordered glowing cards, and curved light filaments connecting lives.

- **Roots** sit at the heart; seven branches orbit around them; grandchildren bloom outward in depth.
- Drag to orbit (yaw + pitch), scroll to zoom, fit-to-view, click any star to open its record.
- **You are here**: the signed-in member's node glows and carries a "You" beacon.
- **Profile photographs** appear as medallions on the constellation cards and as avatars across the list, drawer and header. Members upload their own from the member drawer, and a tree admin can upload on behalf of any member.
- **Branch glow**: any Generation-1 branch carrying at least one family post glows with a warm halo and a ✦ "New story" spark in the 3D constellation, classic tree and list views. The glow refreshes as posts are shared or removed.
- Selecting a person lights their direct bloodline and dims the rest of the constellation.
- Twin grouping is preserved (Adriel & Anaya share `#7` and a twin marker).
- A **Legacy Pulse** bar carries the house sigil, motto, generations, lives, keepers and twin bonds, plus the member's own place in the story.
- **Legacy insights** below the canvas name the longest branch, the twin bond, and the rising edge of the family.
- Three views are available from the lineage toolbar: **3D constellation**, **classic tree**, and a mobile-friendly **list**.

The member drawer adds the narrative layer: the exact line to Joseph & Veronica (with the root couple), **how you are connected to this person** (sibling, parent, spouse, etc.), life-span years, a life story, branch notes, recent branch stories, invitation tools and household child creation.

The constellation is the default on desktop; mobile defaults to the list and keeps the 3D view one tap away.

### 2. Photo-first social family feed

The private family feed now behaves like a modern social network:

- **Unified home timeline** (`/api/feed/home`): one scroll mixes your own family's posts, public stories from houses you follow, and — when your network is quiet — curated Atlas stories, so a brand-new account always lands on a living feed instead of an empty screen.
- Compose a post with **up to four photographs** (JPEG, PNG, WebP) using the photo picker. Photos are uploaded immediately, shown as thumbnails, and can be removed before posting.
- **No-crop framing**: every post photo is kept whole — resized to fit within a generous box while preserving its natural aspect ratio — and rendered full-frame over a blurred, zoomed copy of the same image that fills any letterbox bars. Multi-photo posts become a swipeable/arrow-driven carousel (`1 / 4`), never a ragged collage and never a crop.
- Photo-only posts are welcome — a title and caption are generated if you leave them out.
- **Likes** and **comments** on every family post, with recent comments shown inline, comment counts, "view all comments", double-click/tap-to-like on a photo, and a full-screen photo lightbox.
- Captions, branch tags, category tags, author avatars, timestamps, visibility and delete controls round out each post.
- **Profile pictures** upload as square 640×640 medallions (200×200 thumbnails) and can be set from the member drawer by the member or by an admin on their behalf.
- The composer offers branch, category and visibility selectors. A **public house** can share a story to its public archive while keeping other posts family-only.
- Every image is re-encoded through Pillow (EXIF stripped, resized, converted to WebP) and delivered via **short-lived signed URLs** rather than a public static folder.

### 3. Public sign-up and the Heritage Atlas

Anyone can create a free **explorer account** from the auth screen (`Create`) and enter the public side of KinFolk without gaining access to any private family tree.

The **Heritage Atlas** is a ranked public directory of family houses:

- **Rankings:** Legacy score, Longest lineage, Most interaction, Most lives, and Newest.
- **Every card highlights:** family name, crest, home town, founding year, motto, generations, lives, branches, public stories, reactions, followers and legacy rank.
- **Longest lineage spotlight** names the deepest house currently in view.
- Search by family name, home town or motto; load more houses as the atlas grows.
- **Follow / unfollow** houses; explorers get a personal **Following** shelf.
- **Family house profiles** include a cover identity, origin story, generation-by-generation breakdown, branch index, legacy ledger, public story stream with photos, likes, comments, and house-following.
- **Found a family house:** an explorer can create a new public house with a name, home town, founding year, motto, cover mood, origin story, and optional co-root. They immediately become that house's `tree_admin`, with a starter public story and their own root node, and can grow the tree from the lineage workspace.
- Existing tree admins can open **House settings** from the lineage to add a home town, motto, origin story, cover mood and choose whether the house is listed publicly in the Atlas.

Six public demonstration houses are seeded so the Atlas is alive on first boot:

| House | Home town | Founded | Generations |
| --- | --- | --- | --- |
| The Álvarez–Reyes House | Sevilla, Spain | 1689 | 8 |
| The Okonkwo Lineage | Enugu, Nigeria | 1743 | 7 |
| The Ionescu Family | Brașov, Romania | 1777 | 6 |
| The Tanaka–Mori Family | Kyoto, Japan | 1868 | 6 |
| The Sinclair–Buchan Lineage | Edinburgh, Scotland | 1812 | 5 |
| The Mwangi Heritage | Nairobi, Kenya | 1904 | 5 |

They are populated with public stories by `KinFolk Archive`, reactions, comments and follows from seeded archive voices. They are read-only showcase archives until real keepers belong to them. The private Joseph Edache Family tree is **not** listed unless its admin publishes it.

### 4. Narrative invitations — who they are and where they belong

Invitations are still single-use, node-bound, expiring and optionally protected by a hashed kinship challenge — now with the story of the person attached:

- **Existing unclaimed place:** choose the waiting node and add a relationship description plus a welcoming story.
- **Reserve a new place:** choose **where in the tree** the person should be added (their parent), enter their name, gender, optional birth order and spouse, describe **who they are to the family**, and write the story of their place. KinFolk creates the reserved placeholder node immediately — with correct generation, branch, seniority, twin metadata and notes — and binds the invitation to it.
- Members can reserve places only beneath their own node or inside their own branch; admins can place anywhere in their tree.
- The claim page now opens with a **"Prepared for you by …"** narrative card showing the relationship, the parent, and the inviter's story, and pre-fills the invited name.
- Claiming links the account to that exact place, consumes the token forever, and records everything in the audit log.

### 5. Membership, roles and the vouch door

Private family content remains gated:

- Invite claim → active `member` linked to a node.
- Lobby request → `pending_vouch`; sees only the lobby until **two verified members** vouch, at least one being a branch relative or tree admin.
- Reject / revoke / expiry / claimed-place collisions and active-invite collisions are all guarded.
- Invite tokens are stored as SHA-256 digests; challenge answers and passwords use PBKDF2-HMAC-SHA256 at 600,000 iterations.
- **Explorers** can follow, react, comment and found houses, but cannot read any private tree, feed, media, member details or audit log.
- A public house with no verified keepers cannot accept lobby requests.

| Capability | `tree_admin` | `member` | `explorer` | `pending_vouch` |
| --- | :---: | :---: | :---: | :---: |
| View private lineage, feed, photos | ✅ | ✅ | ❌ | ❌ |
| Post photos / like / comment in family feed | ✅ | ✅ | ❌ | ❌ |
| Reserve places / issue invites | ✅ anywhere | ✅ own branch | ❌ | ❌ |
| Vouch for applicants | ✅ | ✅ | ❌ | ❌ |
| Reject lobby requests / audit log | ✅ | ❌ | ❌ | ❌ |
| Browse Heritage Atlas & follow houses | ✅ | ✅ | ✅ | ❌ |
| React / comment on public stories | ✅ | ✅ | ✅ | ❌ |
| Found a new house | ❌ | ❌ | ✅ | ❌ |

---

## The seeded Joseph Edache Family graph

The seed is **idempotent** and disambiguates repeated names (root Joseph vs. grandchild Joseph; root Veronica vs. grandchild Veronica) by generation and parent.

**Generation 0:** Joseph (patriarch) & Veronica (matriarch).

**Generation 1 — strict birth order:**

| # | Name | Spouse | Children |
| --- | --- | --- | --- |
| 1 | Alice | Emmanuel | Shalva |
| 2 | Blessing | James | Ella, Veronica, David, Joseph |
| 3 | Christiana | — | — |
| 4 | Victoria | Davies | Eldad |
| 5 | Gloria | Femi | Uriel, Adriel (twin), Anaya (twin) |
| 6 | Moses | — | — |
| 7 | Maria | — | — |

**Generation 2 — seniority:** `#1 Ella` → `#2 Veronica` → `#3 David` → `#4 Joseph` → `#5 Eldad` → `#6 Uriel` → `#7 Adriel` (twin) & `#7 Anaya` (twin) → `#9 Shalva`. The missing `#8` follows the family brief exactly.

The seed creates the verified **Moses** tree-admin account linked to Moses's node, three welcoming family posts, six public archive houses, public stories, archive voices, follows, reactions and comments.

---

## Architecture

```text
Family/
├── app/
│   ├── main.py               # app factory, lifespan, middleware, PWA hosting
│   ├── config.py             # pydantic-settings (DB, JWT, uploads, CORS)
│   ├── database.py           # engine/session/Base + additive column upgrades
│   ├── models.py             # FamilyTree, FamilyNode, User, InviteToken, VouchRequest,
│   │                         # VouchApproval, FamilyPost, MediaAsset, FamilyFollow,
│   │                         # StoryReaction, StoryComment, AuditLog
│   ├── schemas.py            # strict Pydantic v2 contracts
│   ├── auth.py               # PBKDF2, JWT, optional auth, role guards
│   ├── graph.py              # branch/subtree helpers, kinship BFS, permissions
│   ├── presenters.py         # privacy-aware API shaping + signed media
│   ├── media_service.py      # Pillow decode/re-encode, WebP, no-crop resize, signed URLs
│   ├── home_service.py       # unified home timeline (family + following + discover)
│   ├── discover_service.py   # Atlas metrics, rankings, profiles, social toggles
│   ├── seed.py               # idempotent Joseph Edache Family + public houses + archive voices
│   ├── audit.py              # audit helper
│   ├── ratelimit.py          # credential failure limiter
│   └── routers/
│       ├── auth.py           # signup, login, claim, lobby, lobby-attach, me
│       ├── discover.py       # directory, house profile, follow, reactions, comments, found house
│       ├── media.py          # photo upload + signed image delivery
│       ├── public.py         # public roster + invite preview
│       ├── tree.py           # tree, node detail/edit, children, house settings
│       ├── verification.py   # narrative invites, vouch queue, promotion, reject
│       └── feed.py           # home feed, family feed, photos, likes, comments, audit
├── frontend/                  # React + TypeScript + Vite SPA
│   ├── src/pages/             # Auth, Home, Tree, Atlas, Family profile
│   ├── src/components/        # PostCard, MediaGallery (no-crop), Composer, FamilyTree, …
│   ├── src/lib/               # api client, auth context, types, formatters
│   └── public/                # manifest, service worker, icons
├── tests/                    # pytest suites
├── scripts/generate_icons.py
├── Dockerfile / docker-compose.yml
├── requirements.txt / .env.example / README.md
```

### Data & storage highlights

- `FamilyTree` carries public-house identity: home town, founded year, motto, origin story, visibility, cover theme, featured flag.
- `FamilyNode` carries generation, birth order, seniority, twin metadata, spouse, parents, household manager, notes, birth/death years and life story.
- `MediaAsset` stores sanitized WebP full + thumbnail files with a `purpose` (`post` = uncropped, aspect-ratio-preserving; `profile` = 1:1 640×640). An asset attaches either to one `FamilyPost` (up to four) or to one `FamilyNode` as its `profile_photo`; old profile files are replaced and cleaned up.
- `FamilyFollow`, `StoryReaction`, `StoryComment` power the social signals for both private feed posts and public house stories.
- `InviteToken` stores only token/answer hashes, expiry, usage/revocation and the narrative fields (`invitation_story`, `invited_relationship`).
- `TreePayload.active_branches` reports every branch that carries at least one family post (`post_count`, `latest_post_at`), driving the glow on the lineage.
- Existing databases receive additive columns automatically on startup (`_add_missing_columns`); new tables are created by SQLAlchemy. No Alembic dependency is required for this project.

### API map

| Method | Path | Access |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | Public — create explorer |
| `POST` | `/api/auth/login`, `/claim`, `/lobby` | Public |
| `POST` | `/api/auth/lobby-attach` | Explorer — request a place without a new account |
| `GET` | `/api/auth/me`, `/api/auth/lobby-status` | Authenticated |
| `GET` | `/api/discover/families` | Public directory (sort/search/rank) |
| `GET` | `/api/discover/families/{slug}` + `/tree` | Public house profile / public tree |
| `POST` | `/api/discover/families` | Explorer — found a house |
| `POST` | `/api/discover/families/{slug}/follow` | Active account |
| `POST` | `/api/discover/posts/{id}/react` | Active account |
| `GET/POST` | `/api/discover/posts/{id}/comments` | Public read / active account write |
| `POST` | `/api/media/upload?purpose=post\|profile` | Verified member — no-crop feed or 1:1 profile photo upload |
| `GET` | `/api/media/{id}?size&exp&sig` | Signed short-lived photo URL |
| `GET` | `/api/tree`, `/api/tree/nodes/{id}` | Verified member; includes profile photo URLs and `active_branches` glow data |
| `PATCH` | `/api/tree/nodes/{id}`, `/api/tree/settings` | Scoped member / admin |
| `POST` | `/api/tree/nodes/{id}/photo` | Member (own place / unclaimed minor) or admin (any member) — attach a profile photo |
| `POST` | `/api/tree/nodes/{id}/children` | Member (own household) / admin |
| `POST/GET` | `/api/verification/invites` | Verified member |
| `DELETE` | `/api/verification/invites/{id}` | Creator / admin |
| `GET` | `/api/verification/requests` | Verified member |
| `POST` | `/api/verification/requests/{id}/vouch` | Verified member |
| `POST` | `/api/verification/requests/{id}/reject` | Admin |
| `GET` | `/api/feed/home` | Active account — unified home timeline (family + followed + curated) |
| `GET/POST` | `/api/feed/posts` | Verified member |
| `POST` | `/api/feed/posts/{id}/react` | Verified member |
| `GET/POST` | `/api/feed/posts/{id}/comments` | Verified member |
| `DELETE` | `/api/feed/posts/{id}` | Author / admin |
| `GET` | `/api/feed/audit` | Admin |
| `GET` | `/api/public/tree`, `/api/public/invites/{token}` | Public, limited |
| `GET` | `/api/health` | Public |

Full OpenAPI docs at `/docs`.

---

## Tests

```bash
python -m pytest -q
```

The suite uses isolated in-memory SQLite and a temporary upload directory. It covers:

- Invite claims, single-use invalidation, revocation, expiry, kinship challenges, node-bound claims and **narrative new-place reservations** (including branch-scoped member placement).
- Pending lobby isolation, two-person vouch approval, branch/admin anchor rules, duplicate and self-vouch rejection, admin decline, explorer lobby attach, lobby/invite collisions and keeper requirements.
- Photo upload validation (types, explorers denied), no-crop aspect-ratio-preserving feed framing, square 640×640 profile photos, WebP sanitisation, signed URL serving and tamper rejection, post attachment limits, post deletion and file cleanup.
- Profile photo permissions: members upload their own place, admins upload on a member's behalf, other nodes are refused, and feed photos cannot be attached as profile pictures.
- Family-post likes, comments, recent-comment previews and counts, plus branch activity glow metadata (`active_branches`).
- Heritage Atlas directory rankings (legacy, generations, interaction), search, public profile generation breakdown, public story media/likes/comments, follows, reactions, comments, house creation, public tree privacy and house settings publishing/delisting.
- Seed idempotency with Joseph Edache Family + six public houses and duplicate-name preservation.
- Tree lineage ordering, twin metadata, seniority, relationship path composition, household child management and claimed-adult edit protection.

---

## Security & privacy notes

- **Private by default:** the Joseph Edache Family is seeded private and never appears in the Atlas unless its admin publishes it via House settings.
- **Explorer boundary:** explorers can only call discovery/social endpoints and media upload is verified-member only; private tree/feed/vouch/audit endpoints return 403.
- **Photos:** uploads are limited to 10 MB, decoded and re-encoded through Pillow (no SVG/HTML, EXIF stripped), resized to fit while preserving the original aspect ratio (no cropping) — profile photos stay 1:1 640×640 (200×200 thumbnail) — stored with random names under `UPLOAD_DIR`, and served only through HMAC-signed, time-limited URLs.
- **Web:** security headers, CSP, HSTS in production over HTTPS, CORS allow-list, GZip, credential failure rate-limiter, PBKDF2 passwords/challenge answers, JWT with issuer verification and live role/status lookup.
- **Audit:** signup, login/failure, invite created/revoked/claimed/challenge-failed, lobby requested/rejected, vouches, promotions, follows, story comments, posts created/deleted/commented, node edits/photos, house founded/settings.
- **Production guard:** the app refuses to start in production with a placeholder JWT secret.

### Production checklist

1. Generate a strong `JWT_SECRET_KEY` and set a unique `ADMIN_PASSWORD` before first seed.
2. Run PostgreSQL (`docker compose up --build`); back up both the database and `family_uploads`.
3. Set `ENVIRONMENT=production`, restrict `CORS_ORIGINS`, terminate TLS at a reverse proxy and keep `UPLOAD_DIR` on persistent storage.
4. Review `MEDIA_MAX_UPLOAD_MB` and `MEDIA_URL_EXPIRE_MINUTES`; the default signed photo URLs expire after 3 hours.
5. Rotate the seeded admin password; optionally back the credential limiter with Redis when running multiple workers.

---

## Seed credentials (summary)

```
Email:    moses@kinfolk.app
Password: Heritage#Moses2024
Role:     tree_admin (linked to Moses's family node)
```

Explore the public side by selecting **Create** on the auth screen, or click **Explore the Heritage Atlas** to browse the six demonstration houses as a guest.

*KinFolk is a private family project. The family names, faces and stories belong to the family.*
