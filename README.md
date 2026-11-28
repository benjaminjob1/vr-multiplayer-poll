# VR Multiplayer Poll

Weekly Sunday VR poll hub for the VR Multiplayer WhatsApp group.

- Sunday VR starts 10:00 UK time
- One poll, both questions:
  - 🎮 What VR game? Multiple answers: Dungeons of Eternity (DoE) 🏰, Battlemarked (Demeo x D&D) ⚔️, Other (comment below) 💬
  - 🎯 Sunday VR - playing tomorrow? Single answer: Yes ✅, Maybe 🤷, No ❌

## Pages

- `index.html` — Vote only, plus shared live results. Vote for both questions, change your vote any time before Sunday 10:00 UK, see result bars with counts per game and per attendance option, plus an attendance summary ("X in, Y maybe, Z out"). "Copy my vote for WhatsApp" button stays.
- `games.html` — Game details + request a game, for everyone. Expandable game cards with blurbs and store links (Steam / Meta Quest / PlayStation), and a form to request a game for a future Sunday. Requests show a status: Pending / Approved for next week ✓ / Not picked this time.
- `fallback.html` — WhatsApp fallback, for everyone. Reads the shared games, so its copy lines always match the current poll. Step-by-step copy run-through (one line at a time) plus the full Poll 1 and Poll 2 line lists with per-line Copy buttons, for posting native WhatsApp polls.
- `manage.html` — Management. Edit this week's games for everyone, approve/reject game requests into next week's draft, set next week's games, and view past weeks' results. Who can *change* things depends on the Manage mode (see below); viewing results and requests is public to everyone in both modes.

## Shared files

- `games.js` — shared API layer: fetches shared state from `/api/state`, device id, vote/request/manage calls, nav and game-card rendering, result bars.
- `styles.css` — shared dark theme. Hero text sits on a solid dark panel (never directly on the photo) so the "VR" title and intro are high-contrast at all sizes.
- `manifest.webmanifest` — installable web app (name "Sunday VR Poll").
- `preview.jpg` — hero / link-preview image (2240×1120). `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png` — app icons / favicon.

## How data works — shared backend

This is no longer device-only. State lives as JSON in a **Vercel Blob store** (`vr-poll-state`, private, OIDC credentials — no static token in the repo), one object per week keyed by the next-Sunday date, e.g. `state-2026-11-29.json`. Everyone who opens the site sees the same games, votes, results and requests.

- `api/state.js` — GET `/api/state`: current week's games, live result counts (hidden when results are admin-only and the caller isn't the admin), requests, next-week draft, whether voting is open, the permissions and what this caller may do (`canVote`, `canManage`, `canRequest`), and your own vote (by `?deviceId=`). Send the admin unlock token as `Authorization: Bearer <token>` (or `?token=`) to see admin-only results and vote while voting is admin-only.
- `api/manage.js` — GET `/api/manage` returns `{ passcodeSet, manageMode, permissions }`; GET `/api/manage?weeks=1` returns past weeks' results (public unless results are admin-only). POST actions: `setup`, `verify`, `change-passcode`, `set-manage-mode` (admin only), `set-permissions` (admin only), and the edit actions `set-games`, `approve-request`, `reject-request`, `set-next-week` (anyone in open manage mode, admin token required in admin-only mode).
- `api/search.js` — GET `/api/search?q=<name>`: live Steam search (public suggest + app-details endpoints) with cover art, price, short description and trailer link per result, plus a pre-filled Meta Horizon search link (Meta has no public search API, so its results can't be listed here). No keys, nothing paid.
- `api/media.js` — GET `/api/media?line=<poll game line>&steam=<appid>`: cover image + trailer for one poll game from Steam, cached server-side in the Blob store (`media-cache.json`, 7-day TTL) so the vote page doesn't hammer Steam. Returns `{ found: false }` when no Steam media exists for a game.
- `api/vote.js` — POST `/api/vote` `{ deviceId, games[], attendance }`: one vote per device (a random device id is generated in localStorage, `vrpoll.device.v1`), changeable any time before Sunday 10:00 UK. After that the vote is closed and results show as final. Each device is counted once.
- `api/request.js` — POST `/api/request` `{ name, link, why, by }`: adds a game request with status `pending`.
- `api/manage.js` — GET/POST `/api/manage`: passcode setup/verify, and (with a valid unlock token) editing games, approving/rejecting requests, setting next week's games, and listing past weeks.
- `lib/state.js` — state shape, next-Sunday logic (Europe/London), results counting, passcode hashing (scrypt) and manage tokens (HMAC, 12-hour expiry), and the read/modify/write logic.
- `lib/http.js` — small JSON helpers. Note: Vercel's Node runtime already parses JSON request bodies and exposes them as `req.body` (the raw stream is then consumed), so `readJsonBody` checks `req.body` first and only falls back to reading the stream. This mattered during local testing — without it every POST arrived empty under `vercel dev`.
- `package.json` — declares `@vercel/blob` (v2). Run `npm install` after cloning so the functions can import it.

### Concurrency

Writes are read-modify-write with optimistic concurrency: read the blob's ETag, `put` with `ifMatch`, and on a conflict re-read and retry (up to 6 times). Vote mutations are keyed by device id, so a retried write re-applies the same vote and never double-counts it.

One Blob quirk worth knowing: the API sometimes returns a **weak ETag** (`W/"..."`) and sometimes a quoted strong ETag (`"..."`), but `put` with `ifMatch` only accepts the **bare hash**. `readBlob` therefore normalises the ETag (strips a leading `W/` and surrounding quotes) before it is used. Without this, the first write of a week succeeds and every later write fails with "ETag mismatch". This was found and fixed during local testing.

### Weekly rollover

When the next Sunday date changes, a new week starts empty, seeded from the previous week's next-week draft (which already contains any requests Ben approved). Past weeks are kept as their own blobs and listed in Manage (dates + results). The permissions, the admin passcode and its signing secret also carry over into the new week, so a new week never resets who can manage, see results, vote or request — in particular, admin-only modes stay usable after rollover.

### Local cache only

localStorage is now just a cache/fallback (`vrpoll.state.cache.v1` holds the last fetched state, `vrpoll.device.v1` holds the device id). Pages fetch shared state on load, show a loading state, and say plainly if the shared results cannot be reached.

## Store search & game media (Steam / Meta Horizon)

- The games page has a search box (`/api/search?q=<name>`). Steam results come live from Steam's public store endpoints: cover/capsule art, price, short description and a trailer link (Steam serves trailers as DASH/HLS streams, so the trailer is a watch-on-Steam link, not an inline video). Each Steam result has a "Request this game" button that pre-fills the game-request form with the name and store link.
- Meta Horizon has no public search API — its search page is a JavaScript shell whose results load client-side, so no Meta results can be listed server-side. The search always returns a pre-filled "Search on Meta Horizon" link instead, and says so on the page. Nothing is faked.
- The vote page shows each poll game's Steam cover art and trailer link (`/api/media`), fetched server-side and cached in the Blob store (`media-cache.json`, 7-day TTL) so the stores aren't hit on every page load. A game with no Steam media keeps its plain text card — never a broken image.
- If a store is unreachable, the search still returns the other store's results (or the Meta link) plus a plain note. No API keys, nothing paid.

## Permissions and the admin passcode

The Manage page has a Permissions section with four settings, stored as `permissions` in the shared Blob state and enforced server-side (not just by hiding UI):

| Setting | Options | Default |
|---|---|---|
| Who can manage | Admin only / Everyone | **Admin only** |
| Who can see results | Everyone / Admin only | **Everyone** |
| Who can vote | Everyone / Admin only | **Everyone** |
| Game requests | Allowed / Not allowed | **Allowed** |

- **Manage** — who can edit this week's games, approve/reject requests, and set next week's games.
- **Results** — when Admin only, `/api/state` returns `results: null, resultsHidden: true` (and past weeks via `/api/manage?weeks=1` return 401) unless the caller sends a valid admin token. Games, voting-open status and requests are still returned so pages render.
- **Vote** — when Admin only, `/api/vote` returns 401 without a valid admin token. The Sunday 10:00 UK deadline still applies in both cases. An unlocked admin's browser sends its token automatically, so Ben can still vote while voting is admin-only.
- **Requests** — when Not allowed, the request form on the games page is disabled and `/api/request` returns 403 `requests-disabled`. Existing requests stay visible.

**The admin is whoever holds the passcode.** Only an unlocked admin can change the permissions (on the Manage page, in the Permissions panel, once unlocked) and only an unlocked admin can change the passcode. The current permissions are shown plainly on the Manage page for everyone.

**First run (Ben, once):** open Manage after the site is deployed. It will say no passcode is set yet — choose a passcode (at least 4 characters, pick something long) and confirm it. That is the only time a passcode is set; after that the page asks for it each session. The passcode is stored as a **salted scrypt hash** inside the Blob state — never in plain text, never in the repo. The unlock token lives in `sessionStorage` only, so closing the tab locks Manage again.

**Normal use:** open Manage, enter the passcode, click Unlock. The page stays unlocked for that tab session (token valid 12 hours). Use Lock to lock it again. While unlocked, the Permissions panel lets you change the permissions and the admin passcode.

**Guessing protection:** after 5 wrong passcode guesses, unlocking is locked out for 15 minutes (the server answers `too-many-attempts`). A correct passcode resets the count. Voting and viewing results are never affected — only passcode unlocking is throttled.

**Changing the passcode:** unlock as admin, then use "Change the admin passcode" on the Manage page. No one else can change it.

**Reset (if the passcode is forgotten):** there is no "forgot passcode" — delete it from the stored state instead:
1. Open the Vercel dashboard → the `vr-multiplayer-poll` project → Storage → `vr-poll-state` Blob store → Blob browser.
2. Open the current week's blob, e.g. `state-2026-11-29.json` (and any other week blobs that have a passcode set).
3. Delete the whole `passcode` field from the JSON (leave the rest untouched) and save. The next Manage visit will offer first-run setup again.
4. Note: deleting the passcode does **not** delete votes, games or requests — only the passcode field. (Deleting the entire blob would wipe that week's votes.)

## Deploy notes

- Vercel project `vr-multiplayer-poll`, team `benjamin-jobs-projects`. The Blob store `vr-poll-state` is already connected (env vars `BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY` on Production/Preview/Development).
- `vercel deploy --prod` from this directory deploys pages + functions + the image files.
- **Do not commit or push `.env.local`, `.vercel/` or `node_modules/`** — they hold real credentials / local state and are gitignored. The five image files (`preview.jpg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png`) live in the repo root, so GitHub-triggered redeploys keep them.
