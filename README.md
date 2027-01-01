# Kinfolk — Your family, one place to share

**KinFolk** is an open heritage platform for every family. Anyone can explore the **Heritage Atlas**, found a family house, grow a kinship-verified tree, share stories and photographs, and invite relatives to claim their prepared place. The seeded **Joseph Edache Family** is just one house now — and it stays private unless its keeper chooses to publish it.

- **Brand:** clean white and gray surfaces, flat borders, Inter throughout, an evergreen action accent, and a text-only “Kinfolk” wordmark shared by the navigation, auth screens, favicon and PWA icons.
- **Built with:** FastAPI · PostgreSQL / SQLite · SQLAlchemy 2 · Pydantic v2 · Pillow · React 18 + TypeScript + Vite PWA.

---

## Quick start

### One command with Docker (PostgreSQL)

```bash
cp .env.example .env
# Strongly recommended: set fresh JWT_SECRET_KEY, MEDIA_SIGNING_KEY and ADMIN_PASSWORD in .env
docker compose up --build
```

Open **http://localhost:8000**. PostgreSQL data and uploaded photographs persist in named volumes (`family_postgres`, `family_uploads`).

**Default keeper / platform moderator credentials**

| Field | Value |
| --- | --- |
| Email | `moses@kinfolk.app` |
| Password | `Heritage#Moses2024` |
| Role | `tree_admin` (Joseph Edache Family) + platform moderator |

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

Open **http://127.0.0.1:8000**. The default `DATABASE_URL=sqlite:///./family.db` works immediately; startup creates, upgrades and seeds the database. Uploaded photographs live under `./uploads`. To start over, stop the server and delete `family.db*` and `uploads/`.

The web app is a **React + Vite** SPA served from `frontend/dist`. Build it once:

```bash
cd frontend
npm install
npm run build        # outputs frontend/dist, served by FastAPI
cd ..
python -m uvicorn app.main:app --reload
```

…or run the Vite dev server (hot reload) alongside the API, which proxies `/api` to `:8000`:

```bash
python -m uvicorn app.main:app --reload    # terminal 1
cd frontend && npm install && npm run dev  # terminal 2 → http://localhost:5173
```

Useful URLs: `/` (landing or home), `/atlas` (Heritage Atlas), `/docs` (OpenAPI), `/api/health`, and `python -m app.seed` (idempotent manual seed).

---

## The journey

### 1. New visitor → explorer

- `/` is a public **landing page**: hero, live platform stats, how KinFolk works, featured houses and fresh public posts from `/api/discover/highlights`. Guests can follow a house and are guided to create an account with a safe `?next=` return path.
- **Create account** makes an `explorer` (name, email, password, optional place). Explorers never see a private tree.
- **Forgot password** emails a single-use reset link (30-minute expiry, SMTP via env; console-logged in development with a `dev_reset_url` shown on-screen when SMTP is not configured).
- After signup, explorers land on `/welcome`: **found a family house** or **explore the Atlas**.
- `/atlas` offers debounced search, five sort lenses (legacy, generations, lives, interaction, newest), house cards and load-more. `/families/{slug}` is the public house profile with origin story, public lineage, permanent public posts, follow and a **join** flow that lets a signed-in explorer pick an open place and enter the lobby (`POST /auth/lobby-attach`).

### 2. Founding a house → keeper

- `POST /api/discover/families` creates a public house with name, home town, founding year, motto, cover mood, origin story and optional co-root. The founder becomes its `tree_admin` (keeper) with a starter public post and their own root node.
- Keepers land on `/tree?welcome=1` with a four-step checklist: **invite relatives**, **share the first post**, **gather two vouches** and **choose house privacy** (private by default, or listed in the Atlas).
- **House settings** (`/settings?tab=house`) manage home town, motto, origin story, cover theme and private/public visibility. Public houses share posts to their public archive; private houses keep everything family-only.

### 3. Invitations → claim → lobby → vouch

- Invitations are single-use, node-bound, expiring and optionally protected by a hashed kinship challenge. Invite links now use **`/invite/{token}`** (legacy `?invite=` links redirect automatically).
- Invitees see the **"Prepared for you"** narrative card (relationship, parent, inviter's story), claim their place (`POST /auth/claim`), and land in the lobby.
- Accounts that request access without an invite enter `/lobby` as `pending_vouch` and see only the lobby until **two verified members** vouch — at least one being a branch relative or tree admin. `/lobby` polls `/auth/lobby-status` and flips automatically once promoted.
- Verified members review the **vouch queue** in `/lobby` (`?status=pending|all`), add a note when vouching, and see history; admins can decline inline. `/api/auth/lobby-status` reports the current vouches and rejections.

### 4. The private family home

- **Home** (`/feed/home`) mixes posts from all your family houses, public posts from houses you follow, and curated Atlas posts. Above the permanent post composer sits a dedicated **24-hour story tray**: stories are scoped to the active house, can hold a photo and/or caption, and start a 5-second full-screen viewer with progress bars and keyboard navigation. Sidebar cards show your house, a good-to-know guide, and follow suggestions for explorers.
- **Lineage** (`/tree`): the interactive 3D constellation, classic tree and list views; profile photos; member drawer with relationship path, life story, branch stories, invitation tools and household child creation; pending users see a lobby callout instead of the tree.
- **Permanent posts:** up to four photos per post (10 MB limit by default, no-crop framing over a blurred backdrop), likes, comments, replies, and share links. Photo-only posts are welcome and remain in the family archive until removed.
- **24-hour stories (different from posts):** photo/caption moments that vanish exactly 24 hours after posting, live only inside the active house, and never appear in the Atlas, comments or post feeds. Expired rows and story photo files are purged on startup and whenever stories are listed, created or deleted. All images are re-encoded through Pillow (EXIF stripped, WebP) and served through short-lived signed URLs.
- **Membership & roles:** invite claim → active `member` linked to a node; explorer accounts can follow, react, comment and found a house but cannot read private trees, feeds, media or audit logs.

| Capability | `tree_admin` | `member` | `explorer` | `pending_vouch` |
| --- | :---: | :---: | :---: | :---: |
| View private lineage, feed, photos | ✅ | ✅ | ❌ | ❌ |
| Post photos / like / comment in family feed | ✅ | ✅ | ❌ | ❌ |
| Reserve places / invite | ✅ anywhere | ✅ own branch | ❌ | ❌ |
| Vouch for applicants / see vouch queue | ✅ | ✅ | ❌ | ❌ |
| Decline lobby requests / audit log | ✅ | ❌ | ❌ | ❌ |
| Browse Heritage Atlas, follow houses | ✅ | ✅ | ✅ | ❌ |
| React / comment on public posts | ✅ | ✅ | ✅ | ❌ |
| Found a new house | ❌ | ❌ | ✅ | ❌ |

### 5. Settings, safety and moderation

- `/settings` tabs: **Profile** (name, bio, place, avatar), **Account** (email, password change that returns a fresh token, sign out), **House** (keeper-only privacy/identity), and **Moderation** (platform moderators only).
- **Change password** requires the current password and returns a fresh JWT; all other sessions are invalidated via a token version claim. Logout is stateless (token discarded client-side, best-effort `/auth/logout`).
- **Community reports:** signed-in accounts can report public posts and comments. Moderators see the open queue with counts at `/settings?tab=moderation`, and can **dismiss** or **remove** with an optional note. Removed comments are hidden from counts and lists; removing a post hides it from public feeds. Sibling open reports on the same item resolve together.
- **Account safeguards:** PBKDF2-HMAC-SHA256 (600,000 iterations) for passwords and kinship answers, SHA-256-hashed invite and reset tokens, credential and recovery rate limiting, generic responses on forgot-password, and password rules (8+ characters, at least one letter and one number).

---

## What is inside

### Brand & shell

- `lib/auth.tsx` exposes `applyToken`, `refreshUser`, `setUser`, `safeNextPath`, `landingFor`; a 401 broadcasts `kinfolk:unauthorized` and clears the session.
- `NavBar` has an account dropdown, guest actions and a mobile bottom bar; `Modal` traps focus, closes on Escape and restores focus; `Toast` handles info and error messages.
- Accessible shell: skip link, `main#main`, labelled controls, radio-card house visibility picker, keyboard-visible focus rings, `prefers-reduced-motion` support.
- PWA: refreshed `manifest.json`, cache bump `kinfolk-shell-v3.3.0`, wordmark-only favicon and icons regenerated via `python scripts/generate_icons.py`.

### Heritage Atlas

- Ranked public directory of family houses: legacy score, longest lineage, most interaction, most lives, newest.
- Cards highlight crest, home town, founding year, motto, generations, lives, branches, public posts, reactions, followers and legacy rank.
- House profiles include cover identity, origin story, generation-by-generation lineage with "Claimed" and "Place open" badges, branch index, legacy ledger and a public post stream with photos, likes and comments.
- Six public demonstration houses are seeded so the Atlas is alive on first boot:

| House | Home town | Founded | Generations |
| --- | --- | --- | --- |
| The Álvarez–Reyes House | Sevilla, Spain | 1689 | 8 |
| The Okonkwo Lineage | Enugu, Nigeria | 1743 | 7 |
| The Ionescu Family | Brașov, Romania | 1777 | 6 |
| The Tanaka–Mori Family | Kyoto, Japan | 1868 | 6 |
| The Sinclair–Buchan Lineage | Edinburgh, Scotland | 1812 | 5 |
| The Mwangi Heritage | Nairobi, Kenya | 1904 | 5 |

They are seeded with public posts by `KinFolk Archive`, reactions, comments and follows. The private **Joseph Edache Family** is **not** listed unless its admin publishes it.

### The seeded Joseph Edache Family graph

The seed is **idempotent** and disambiguates repeated names (root Joseph vs. grandchild Joseph; root Veronica vs. grandchild Veronica) by generation and parent.

- **Generation 0:** Joseph (patriarch) & Veronica (matriarch).
- **Generation 1 (birth order):** 1 Alice (m. Emmanuel → Shalva) · 2 Blessing (m. James → Ella, Veronica, David, Joseph) · 3 Christiana · 4 Victoria (m. Davies → Eldad) · 5 Gloria (m. Femi → Uriel, Adriel (twin), Anaya (twin)) · 6 Moses · 7 Maria.
- **Generation 2 (seniority):** #1 Ella → #2 Veronica → #3 David → #4 Joseph → #5 Eldad → #6 Uriel → #7 Adriel (twin) & #7 Anaya (twin) → #9 Shalva. The missing #8 follows the family brief exactly.

The seed creates the verified **Moses** tree-admin account (also platform moderator), linked to Moses's node, plus three welcoming family posts, the six public archive houses, archive voices, follows, reactions and comments.

---

## Architecture

```text
Family/
├── app/
│   ├── main.py               # app factory, lifespan, middleware, PWA hosting
│   ├── config.py             # pydantic-settings (DB, JWT, uploads, email, CORS)
│   ├── database.py           # engine/session/Base + additive column upgrades
│   ├── models.py             # FamilyTree, FamilyNode, User, InviteToken, VouchRequest,
│   │                         # VouchApproval, FamilyMembership, FamilyPost, FamilyStory,
│   │                         # MediaAsset, FamilyFollow, StoryReaction, StoryComment,
│   │                         # CommentReport, PostReport, PasswordResetToken, AuditLog
│   ├── schemas.py            # strict Pydantic v2 contracts
│   ├── auth.py               # PBKDF2, JWT (ver claim), optional auth, role guards
│   ├── email_service.py      # console/SMTP mail + reset email builder
│   ├── graph.py              # branch/subtree helpers, kinship BFS, permissions
│   ├── presenters.py         # privacy-aware API shaping + signed media
│   ├── media_service.py      # Pillow decode/re-encode, WebP, no-crop resize, signed URLs
│   ├── home_service.py       # unified home timeline (all member houses + following + discover)
│   ├── membership.py         # active-house context from X-House / default house
│   ├── story_service.py      # 24-hour story lifetime, expiry purge and story media cleanup
│   ├── discover_service.py   # Atlas metrics, rankings, profiles, social toggles, highlights
│   ├── seed.py               # idempotent Joseph Edache Family + public houses + archive voices
│   ├── audit.py / ratelimit.py
│   └── routers/
│       ├── auth.py           # signup, login, claim, lobby, lobby-attach, recovery, me
│       ├── discover.py       # directory, highlights, following, profiles, follow, reactions, comments, reports, found house
│       ├── moderation.py     # report queue, dismiss/remove resolution
│       ├── media.py          # post/profile/story photo upload + signed image delivery
│       ├── public.py         # public roster + invite preview
│       ├── tree.py           # tree, node detail/edit, children, house settings
│       ├── verification.py   # narrative invites, vouch queue, promotion, reject
│       ├── feed.py           # home feed, permanent posts, photos, likes, comments, audit
│       └── stories.py        # house-scoped 24-hour stories list/create/delete
├── frontend/                  # React + TypeScript + Vite PWA
│   ├── src/pages/             # Landing, Auth, Forgot/Reset, Invite, Lobby, Welcome, Home,
│   │                          # Tree, Atlas, FamilyProfile, Profile, Settings, NotFound
│   ├── src/components/        # Brand, NavBar, PostCard, Composer, StoryTray, StoryComposer,
│   │                          # StoryViewer, Modal, ReportModal, …
│   ├── src/lib/               # api, auth, types, format, stories
│   └── public/                # manifest, service worker, icons
├── tests/                     # pytest suites
├── scripts/generate_icons.py
├── .github/workflows/ci.yml
├── Dockerfile / docker-compose.yml
├── requirements.txt / .env.example / README.md
```

### Data & storage highlights

- `FamilyTree` carries public-house identity: home town, founded year, motto, origin story, visibility (`private`/`public`), cover theme, featured flag.
- `FamilyNode` carries generation, birth order, seniority, twin metadata, spouse, parents, household manager, notes, birth/death years, life story and profile photo.
- `User` carries `role`, `status`, `token_version`, `is_platform_admin`, profile fields and an optional claimed node.
- `PasswordResetToken` stores only a SHA-256 digest with expiry/usage; `PostReport` and `CommentReport` track community reports and resolution notes.
- `MediaAsset` stores sanitized WebP full + thumbnail media (`post` = uncropped, aspect-ratio-preserving; `story` = uncropped 24-hour story photo; `profile` = 1:1 640×640). With `MEDIA_STORAGE=filesystem` they live under `UPLOAD_DIR`; with `MEDIA_STORAGE=database` the bytes live in `MediaBlob` (`media_blobs`) so free hosts with ephemeral disks keep photos. Assets attach either to one `FamilyPost` (up to four), one `FamilyNode` as its profile photo, or one `FamilyStory` (one photo, attached once); replaced and expired story media are cleaned up.
- `FamilyStory` is deliberately separate from permanent posts: `tree_id`, `author_user_id`, optional unique `media_id`, optional 280-character `caption`, `created_at` and `expires_at` (always `created_at + 24 hours`). Queries always require `expires_at > now`; the house keeper or author can delete a story early.
- `InviteToken` stores only token/answer hashes, expiry, usage/revocation and narrative fields (`invitation_story`, `invited_relationship`).
- Existing databases receive additive columns automatically on startup (`_add_missing_columns`); new tables are created by SQLAlchemy. No Alembic dependency is required.

### API map

| Method | Path | Access |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | Public — create explorer |
| `POST` | `/api/auth/login`, `/claim`, `/lobby` | Public |
| `POST` | `/api/auth/lobby-attach` | Explorer — request a place without a new account |
| `POST` | `/api/auth/forgot-password` | Public — generic 202; `dev_reset_url` only in development without SMTP |
| `POST` | `/api/auth/reset-password` | Public — consume reset token, returns fresh token |
| `POST` | `/api/auth/change-password` | Authenticated — returns fresh token, invalidates other sessions |
| `POST` | `/api/auth/logout` | Authenticated — best-effort stateless logout |
| `GET/PATCH` | `/api/auth/me`, `/api/auth/lobby-status` | Authenticated |
| `GET` | `/api/discover/highlights` | Public — landing page stats, featured houses, fresh public posts |
| `GET` | `/api/discover/following` | Active account — houses you follow |
| `GET` | `/api/discover/families` | Public directory (sort/search/rank) |
| `GET` | `/api/discover/families/{slug}` + `/tree` | Public house profile / public lineage |
| `POST` | `/api/discover/families` | Explorer — found a house |
| `POST` | `/api/discover/families/{slug}/follow` | Active account |
| `POST` | `/api/discover/posts/{id}/react` | Active account |
| `GET/POST` | `/api/discover/posts/{id}/comments` | Public read / active account write |
| `POST` | `/api/discover/comments/{id}/react` | Active account |
| `POST` | `/api/discover/posts/{id}/report` + `/comments/{id}/report` | Active account |
| `GET` | `/api/moderation/reports?status=open\|all` | Platform moderator — `{items, open_count}` |
| `POST` | `/api/moderation/reports/{kind}/{id}/resolve` | Platform moderator — `{action: "dismiss"\|"remove", note?}` |
| `POST` | `/api/media/upload?purpose=post\|profile\|story` | Verified member — no-crop post, 1:1 profile or no-crop 24-hour story photo |
| `GET` | `/api/media/{id}?size&exp&sig` | Signed short-lived photo URL |
| `GET` | `/api/tree`, `/api/tree/nodes/{id}` | Verified member; includes profile photos and `active_branches` glow data |
| `PATCH` | `/api/tree/nodes/{id}`, `/api/tree/settings` | Scoped member / keeper |
| `POST` | `/api/tree/nodes/{id}/photo`, `/api/tree/photo` | Member (own place) or keeper |
| `POST/DELETE` | `/api/tree/nodes/{id}/children`, `/api/tree/nodes/{id}` | Member (own household) / keeper |
| `POST/GET` | `/api/verification/invites` | Verified member |
| `DELETE` | `/api/verification/invites/{id}` | Creator / keeper |
| `GET` | `/api/verification/requests?status=pending\|all` | Verified member |
| `POST` | `/api/verification/requests/{id}/vouch` | Verified member |
| `POST` | `/api/verification/requests/{id}/reject` | Keeper |
| `GET` | `/api/feed/home` | Active account — unified home timeline |
| `GET/POST` | `/api/feed/posts` | Verified member — permanent posts (public posts via house archive) |
| `PATCH/DELETE` | `/api/feed/posts/{id}` | Author / keeper |
| `POST` | `/api/feed/posts/{id}/react`, `/comments`, `/comments/{id}/react` | Verified member |
| `GET/POST` | `/api/stories` | House member — active 24-hour stories in the active `X-House` (never public) |
| `DELETE` | `/api/stories/{id}` | Story author / house keeper |
| `GET` | `/api/feed/audit` | Keeper |
| `GET` | `/api/public/tree`, `/api/public/invites/{token}` | Public, limited |
| `GET` | `/api/health` | Public |

Full OpenAPI docs at `/docs`.

---

## Configuration notes

- **Account recovery email:** set `EMAIL_BACKEND=smtp`, `SMTP_HOST`, `SMTP_PORT`, optional `SMTP_USERNAME`/`SMTP_PASSWORD`, `SMTP_USE_TLS`/`SMTP_USE_SSL`, plus `EMAIL_FROM` and `PUBLIC_BASE_URL`. In development the default `console` backend logs the message and the API returns a `dev_reset_url` when SMTP is not configured. Reset links are single-use and expire after `PASSWORD_RESET_EXPIRE_MINUTES` (30).
- **Media URLs:** set `MEDIA_SIGNING_KEY` to a dedicated secret, or leave it empty to derive a key from `JWT_SECRET_KEY`.
- **Media storage:** `MEDIA_STORAGE=filesystem` (default) writes WebP files under `UPLOAD_DIR`; set `MEDIA_STORAGE=database` on ephemeral hosts (such as Render's free tier) to persist photo bytes in `media_blobs` in the app database.
- **Production guard:** the app refuses to start in production with a placeholder JWT secret.

---

## Deploy to Render (free tier) with Neon

`render.yaml` defines a free Render Docker web service (`kinfolk-family`) backed by **Neon PostgreSQL** (Render's own Postgres is not used):

- **Free Render web service:** HTTPS on `https://kinfolk-family.onrender.com`, sleeps after 15 minutes idle and cold-starts on the next visit.
- **Neon PostgreSQL:** free database for accounts, houses, posts, stories and - with `MEDIA_STORAGE=database` - compressed photo blobs, so uploads survive Render restarts.
- **Generated secrets:** `JWT_SECRET_KEY` and `MEDIA_SIGNING_KEY` are generated by Render. `DATABASE_URL` and `ADMIN_PASSWORD` are prompted at Blueprint creation and never committed.

### One-time setup

1. Create a free project at [Neon](https://console.neon.tech) and copy its PostgreSQL connection string (it must include `?sslmode=require`).
2. In the [Render Dashboard](https://dashboard.render.com), choose **New -> Blueprint** and select the private `Moses2411/kinfolk` repository.
3. When prompted, paste the Neon connection string as `DATABASE_URL` and enter a strong `ADMIN_PASSWORD` for `moses@kinfolk.app`. Approve the free plan and deploy.
4. Open `https://kinfolk-family.onrender.com/api/health`; it should return `"status":"ok"` and `"database":"ok"`. The first request after idle can take up to a minute while Render wakes the service.
5. Sign in as `moses@kinfolk.app`, copy invite links for your family, and share the HTTPS link so they can install the PWA.

### Neon notes

- Set `MEDIA_STORAGE=database` (already in `render.yaml`) so no persistent Render disk is needed; photos are stored as WebP blobs in `media_blobs`. Keep the Neon free-plan 0.5 GB storage limit in mind for large photo collections.
- The startup schema step (`Base.metadata.create_all` plus additive column upgrades) creates/updates tables in Neon automatically on deploy.
- If your Neon connection string starts with `postgres://`, change it to `postgresql://` for SQLAlchemy.
- Back up Neon regularly (Neon's built-in branches/PITR on paid plans or `pg_dump`).

### Production environment

- `PUBLIC_BASE_URL=https://kinfolk-family.onrender.com` and `CORS_ORIGINS=https://kinfolk-family.onrender.com` are set in `render.yaml`; change both if you rename the service or add a custom domain.
- `EMAIL_BACKEND` defaults to `console`, so password-reset links are written to Render logs. Invitation links are copied from the app. To send recovery email later, set `EMAIL_BACKEND=smtp` plus `SMTP_*` and `EMAIL_FROM` in the Render dashboard.
- Render's free tier may restrict outbound SMTP; use an HTTPS email API or upgrade plans if you need password-reset email delivery.
- The app applies additive schema upgrades automatically at startup; back up Neon regularly.

### Install as a mobile app (PWA)

Kinfolk is installable directly from the deployed HTTPS link — no app store required:

- **Android (Chrome):** open the link → menu ⋮ → **Install app** (or **Add to Home screen**).
- **iPhone (Safari):** open the link → **Share** → **Add to Home Screen**.

It launches standalone with the Kinfolk wordmark icon, works with the existing service-worker shell cache, and keeps the 24-hour story viewer and hold-to-pause gestures on touch screens.

---

## Tests

```bash
# Backend (isolated in-memory SQLite + temp upload dir)
python -m pytest -q

# Frontend
cd frontend
npm run typecheck
npm run build
```

CI runs the same checks on every push/PR (`.github/workflows/ci.yml`). The backend suite covers:

- Invite claims, narrative place reservations, branch-scoped placement, revocation, expiry and kinship challenges; pending lobby isolation, two-person vouch rules, decline and keeper requirements.
- Public launch behaviour: landing highlights, explorer signup and follow flow, open Atlas, founding a house and keeper checklist data, private-house boundaries, lobby attach and vouch history, report submission and moderation actions, comment/post hiding cascades.
- Account recovery: forgot-password generic responses, dev reset URL, single-use/expiry enforcement, token invalidation via `token_version`, change-password and logout.
- Photo upload validation, no-crop framing, square profile photos, WebP sanitisation, signed URL serving and tamper rejection, profile photo permissions and cleanup.
- Family-post likes, comments, recent-comment previews, counts and `active_branches` glow metadata.
- 24-hour stories: photo/caption creation, exact 24-hour expiry span, same-house visibility, author/keeper deletion, attached and orphaned media cleanup, validation/ownership, expired-story purge, explorer denial and active-house isolation.
- Atlas rankings, search, public profiles, public posts, follows, reactions, comments, reports, house creation, public tree privacy and house settings publishing/delisting.
- Seed idempotency, lineage ordering, twin metadata, seniority, relationship paths and household child management.

---

## Security & privacy notes

- **Private by default:** the Joseph Edache Family is seeded private and never appears in the Atlas unless its keeper publishes it via House settings.
- **Explorer boundary:** explorers can only call discovery/social endpoints; media upload is verified-member only; private tree/feed/vouch/audit endpoints return 403.
- **Photos:** uploads are limited to `MEDIA_MAX_UPLOAD_MB` (default 10 MB), decoded and re-encoded through Pillow (no SVG/HTML, EXIF stripped), resized preserving aspect ratio (profile photos 1:1 640×640), stored with random names under `UPLOAD_DIR`, and served only through HMAC-signed, time-limited URLs.
- **Web:** security headers, CSP, HSTS in production over HTTPS, CORS allow-list, GZip, credential failure and signup/recovery rate limiting, PBKDF2 passwords/challenge answers, JWT with issuer + `ver` claim checks and live role/status lookup.
- **Audit:** signup, login/failure, password reset/change, invite created/revoked/claimed/challenge-failed, lobby requested/rejected, vouches, promotions, follows, story comments, reports filed/resolved, posts created/deleted/commented, node edits/photos, house founded/settings.

### Production checklist

1. Generate strong `JWT_SECRET_KEY` and `MEDIA_SIGNING_KEY`; set a unique `ADMIN_PASSWORD` before first seed and rotate the seeded password afterwards.
2. Set `ENVIRONMENT=production`, `PUBLIC_BASE_URL` to your HTTPS origin, and `CORS_ORIGINS` to the same origin.
3. Configure `EMAIL_BACKEND=smtp` with real SMTP credentials so password resets reach users.
4. Run PostgreSQL (`docker compose up --build`); back up both the database and `family_uploads`.
5. Terminate TLS at a reverse proxy, keep `UPLOAD_DIR` on persistent storage, and optionally back the rate limiter with Redis when running multiple workers.

---

## Seed credentials (summary)

```
Email:    moses@kinfolk.app
Password: Heritage#Moses2024
Role:     tree_admin (Joseph Edache Family) + platform moderator
```

Explore the public side by selecting **Create account** on the auth screen, or open **Explore the Heritage Atlas** to browse the six demonstration houses as a guest.

*KinFolk is an open platform for every family. The seeded Joseph Edache Family names, faces and stories belong to that family and stay private.*
