# VR Multiplayer Poll

Weekly Sunday VR poll hub for the VR Multiplayer WhatsApp group.

- Live site: https://vr-multiplayer-poll.vercel.app
- Repo: https://github.com/benjaminjob1/vr-multiplayer-poll (public since 3 Dec 2026)
- Sunday VR starts **10:00 UK time**. Vote for both questions, change your vote any time before **Sunday 12:00 UK**, when voting closes. Changing a vote can be cancelled (discard changes, saved vote untouched), and a voter can delete their own vote (with confirmation) on both vote pages. Votes reset at the end of Sunday, UK time.
- One poll, both questions:
  - 🎮 What VR game? Multiple answers — this week's games, plus Other 💬
  - 🎯 Sunday VR - playing today? Single answer: Yes ✅, Maybe 🤷, No ❌

This week's games change week to week: a new week carries over last week's games, plus approved requests, minus anything the admin removed (see Weekly rollover below). See the live site for the current list.

## Pages

- `index.html` — Vote only, plus shared live results and a preview of next week's poll (the draft, or this week's games when no draft is set). Vote for both questions, change your vote any time before Sunday 12:00 UK, see result bars with counts per game and per attendance option, plus an attendance summary ("X in, Y maybe, Z out"). "Copy my vote for WhatsApp" button stays. Each game has an expandable ▾ Details toggle (see Details parity below).
- `next-week.html` — **Vote early for next week**: a separate page for next Sunday's poll, before it shows up on the main vote page. It shows next week's draft games and lets anyone vote on them + attendance early. Early votes are stored in next week's own state blob (see below), so when the Sunday-night reset rolls over they are already there as that week's votes, changeable until that Sunday 12:00 UK like any vote. The "Other" suggestion box works there too, and its "request" checkbox files the suggestion for the *following* week's poll. The page counts down to the rollover and then hands over to the main vote page. Linked from the nav on every page and from the preview section on `index.html`.
- `games.html` — Game details + request a game, for everyone. Expandable game cards with blurbs and store links (Steam / Meta Quest / PlayStation), and a form to request a game for a future Sunday. Requests show a status: Pending / Approved for next week ✓ / Not picked this time. Your own pending request (made on this device, including via Other on the vote page) shows **Edit my request** and **Cancel my request**; only that device can edit or cancel it, and only while it is still pending. Editing reuses the request form (name, links, platforms, why, your name) with Save changes / Cancel edit. Below the search box, a **Suggested multiplayer VR games** section (see below) and a **Games we own** section with each voter's Steam-imported VR library (see Steam account linking below).
- `fallback.html` — WhatsApp fallback, for everyone. Reads the shared games, so its copy lines always match the current poll. Step-by-step copy run-through (one line at a time) plus the full Poll 1 and Poll 2 line lists with per-line Copy buttons, for posting native WhatsApp polls.
- `manage.html` — Management. Edit this week's games for everyone, approve/reject game requests into next week's draft, set next week's games, view past weeks' results, and (admin only) manage votes: list every vote for the current and next week, edit a vote's name/games/playing answer, or delete it — including after voting closes. Who can *change* things depends on the Manage mode (see below); viewing results and requests is public to everyone in both modes.

## Shared files

- `games.js` — shared API layer: fetches shared state from `/api/state`, device id, vote/request/manage calls, nav and game-card rendering, result bars.
- `suggestions.js` — the suggested games and their data (ratings, release year, max players, blurbs, warnings, store links). **Edit suggested-game data here, not in `games.html`.**
- `ratings.js` — stored Steam rating data used by the suggestion cards and details panels.
- `styles.css` — shared dark theme. Hero text sits on a solid dark panel (never directly on the photo) so the "VR" title and intro are high-contrast at all sizes.
- `manifest.webmanifest` — installable web app (name "Sunday VR Poll").
- `preview.jpg` — hero / link-preview image (2240×1120). `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png` — app icons / favicon.

## Suggested games

The games page lists suggested games: 54 hand-checked entries (30 multiplayer VR plus 24 Dreamport catalogue games, Half-Life 2 included; Beat Saber was already in both and Rec Room stays out as it shut down in June 2026), and any future Dreamport catalogue game not already suggested is merged in automatically at runtime. Ranked with a Sort by dropdown (Recommended, Most owned, Top rated, Most recent, A–Z). The top-ranked suggestions show first, with the full list available.

- **Recommended (default)** weights the share of voters who own the game, then player-count fit to the group (closest to / at or above the voter count scores best — oversized lobbies get no extra credit), then rating and recency scored together. **Most owned** is a plain raw count, for comparison.
- Every card shows the Steam % positive, review count, release year, max player count where known, who owns it, a blurb, and honest platform / cross-play status. Dreamport cards carry the 🌌 Dreamport badge and link; some are single-player games played together or watched as a group inside Somnium Space, and their tags say so. Rec Room is deliberately excluded (shut down June 2026).
- **Ben & NeonOtter picks** is a manual shortlist at the top. The Bump button moves a game up that list — it only appears when the site owner's voter name is selected *and* Manage is unlocked.

**Maintaining the list:** suggested-game data lives in `suggestions.js`. The list is re-checked weekly (Sundays ~12:00 Paris, after the 10:00 UK VR start): new multiplayer VR titles are researched and the entries are checked for dead links, stale ratings, dates and player counts — but nothing goes live without approval; proposals only. Steam scores/review counts update automatically at runtime (23 Dec 2026): pages fetch `/api/ratings?suggested=1`, which reads Steam's `IUserReviewsService/GetAppReviews` server-side, CDN-cached 6 hours with 24-hour stale-while-revalidate, merged over the baked `suggestions.js`/`ratings.js` fallback — no redeploy or approval needed for score/count changes. Per-game review basis (all-languages vs English, all purchases for free games) is in `lib/suggested-ratings.json`; Population: One (Meta only) stays manual. `scripts/update-ratings.js` can refresh the baked fallback. Adding/removing games, player-count/cross-play changes and shutdowns still need approval; Sunday refresh proposes those, midweek check covers dates/player counts/existence.

## Details parity

Wherever a game appears, it shows the same details as the suggested cards: a tag with max player count, ownership, rating, blurb, ⚠️ warning notes (which replace the generic cross-platform line when one applies) and store links. This holds on the top Game details cards, Games we own, the request list, the vote and next-week options, and shared results — via a separate ▾ Details toggle that never votes when expanded. Search results stay store-only; nothing is invented for unknown games. A warning note's text shows on hover, and the per-game note (e.g. when a game's co-op or cross-play status changes) lives with that game's entry in `suggestions.js`.

## Dreamport (Somnium Space)

[Dreamport](https://dreamport.benjob.me) is the Somnium Space game catalogue. The poll links to it in the nav (🌌 Dreamport, new tab) and integrates in three places, all optional and none needed to vote:

- **Dreamport games in Other search:** Dreamport is not a separate panel or a separate pick under Other. The Other box is labelled optional (skip unless Other is picked; type your own name, or expand the optional Suggestions toggle, which typing also opens, with results grouped by source) and searches this week's poll, the Dreamport catalogue, other voters' Other suggestions (shown in the expandable suggestions and in results, exact wording reused so they group), suggested games and live Steam. Picking a Dreamport result just fills the Other box with that game name, like any other game; there is no pick via Dreamport under Other. A Dreamport game already in the poll (normal or Dreamport variant) is not repeated as a catalogue result, the poll result is the one to pick. Earlier votes with separate Dreamport picks still count and can be kept or unticked when editing. Search and Suggested are VR multiplayer only (27 Dec 2026): Steam search filters out DLC, flat and single-player results by app-details type/categories, single-player Dreamport entries are marked singlePlayer in suggestions.js and filtered from Suggested, Other search and the Manage picker, and future Dreamport titles only auto-suggest once classified multiplayer. Other search warns when the text looks like a game already in the poll and offers to pick that instead of splitting votes with Other. Dreamport variant poll options show full details, direct Dreamport link and original game details. Same Other behaviour on next-week.
- **Shared account:** "Use my Dreamport account" by the name field goes to `https://dreamport.benjob.me/?connect=vrpoll` in the same tab. Dreamport sends the voter back with a one-time `?dreamport-code=`, which the page strips from the address bar at once and exchanges through `POST /api/state?dreamport=exchange { action: "exchange", code }`. Only `{ token, name }` is kept, in this browser's localStorage (`vrpoll.dreamport.v1`); it fills the voter name in when no name is chosen yet. The token is never stored server-side, never logged, and never sent to `/api/vote`. Disconnect forgets it in this browser only.
- **Catalogue proxy:** Dreamport sends no CORS headers, so `GET /api/state?dreamport=1` fetches `https://dreamport.benjob.me/api/games` server-side and returns the catalogue with full-details fields (`id`, `name`, `steamAppId`, `multiplayer`, `kind`, `status`, cover image, price, score, play facts, original links, sale end, last checked, votes and price history; personal marks are never proxied), CDN-cached for an hour. If Dreamport is unreachable it answers 502 and search simply has no Dreamport results and voting is unaffected.
- **Adding a game that is both:** on the Games tab (Manage unlocked) and in the Manage picker, a game that is both a normal game and a Dreamport game offers Add normal, Add 🌌 Dreamport, or Add both. The Dreamport entry is a separate poll option ("<name> via Dreamport 🌌", stored with `variant: "dreamport"` and its `dreamportId`); whichever variant is already in the poll is noted and only the missing one is offered. When a Dreamport variant is in the poll, Other search shows that poll option instead of a catalogue result that would fill Other and split the count. Adding both needs two of the 12 poll slots.

The proxy lives in `lib/dreamport.js` and is routed through `api/state.js` (`?dreamport=1` / `?dreamport=exchange`), folded in to stay within the Hobby 12-serverless-function limit, like email unsubscribe.

## How data works — shared backend

State lives as JSON in a **Vercel Blob store** (`vr-poll-state`, private, OIDC credentials — no static token in the repo), one object per week keyed by the next-Sunday date, e.g. `state-<next-Sunday>.json`. Everyone who opens the site sees the same games, votes, results and requests.

- `api/state.js` — GET `/api/state`: current week's games, live result counts (hidden when results are admin-only and the caller isn't the admin), requests, next-week draft, whether voting is open, the permissions and what this caller may do (`canVote`, `canManage`, `canRequest`), and your own vote (by `?deviceId=`). `?week=<YYYY-MM-DD>` serves next week's state instead (current week by default; any other week is rejected with `bad-week`) — that is how the early-voting page reads next week's draft and early votes. Send the admin unlock token as `Authorization: Bearer <token>` (or `?token=`) to see admin-only results and vote while voting is admin-only.
- `api/manage.js` — GET `/api/manage` returns `{ passcodeSet, manageMode, permissions }`; GET `/api/manage?weeks=1` returns past weeks' results (public unless results are admin-only). POST actions: `setup`, `verify`, `change-passcode`, `set-manage-mode` (admin only), `set-permissions` (admin only), and the edit actions `set-games`, `approve-request`, `reject-request`, `set-next-week` (anyone in open manage mode, admin token required in admin-only mode).
- `api/search.js` — GET `/api/search?q=<name>`: live Steam search (public suggest + app-details endpoints) with cover art, price, short description and trailer link per result, plus a pre-filled Meta Horizon search link (Meta has no public search API, so its results can't be listed here). No keys, nothing paid.
- `api/media.js` — GET `/api/media?line=<poll game line>&steam=<appid>`: cover image + trailer for one poll game from Steam, cached server-side in the Blob store (`media-cache.json`, 7-day TTL) so the vote page doesn't hammer Steam. Returns `{ found: false }` when no Steam media exists for a game.
- `api/vote.js` — POST `/api/vote` `{ deviceId, games[], attendance, otherSuggestion?, requestOther?, week?, anonToken? }`: one vote per device (a random device id is generated in localStorage, `vrpoll.device.v1`), changeable any time before Sunday 12:00 UK. After that the vote is closed and results show as final. Each device is counted once. **One vote per name too (5 Dec 2026):** a vote cast with a name adopts and replaces any earlier vote under that same name from another device, so the same person can never count twice — anonymous votes stay one per device. **Anonymous voter ID (5 Dec 2026):** a first anonymous vote is issued a random code (`VR-XXXX-XXXX-XXXX`, returned once in the reply as `anonToken`); only its SHA-256 hash is stored on the vote, never the code itself. Sending the code with a later vote adopts the vote carrying its hash, from any device — including when the voter adds a name to an anonymous vote, which becomes the named vote and spends the code. A wrong code adopts nothing and the vote is a new one. Picking "Other" can carry a free-text suggestion, stored with the vote and shown in the results; `requestOther: true` also files it as a game request for next week (no duplicate if one already exists). `week` is the Sunday key the vote belongs to — the current week by default, or next week's key for early voting from `next-week.html`; any other week is rejected. Vote emails name the Sunday the vote is for, so an early vote's email doesn't read as a vote for the closed current week.
- `api/request.js` — POST `/api/request` `{ name, link, why, by, deviceId }`: adds a game request with status `pending`, storing only a hash of the requesting device id as its owner. POST `{ action: "cancel", id, deviceId }` cancels and POST `{ action: "edit", id, deviceId, request }` edits your own still-pending request (403 for another device, 409 once approved/not picked; a pre-feature request with no owner can be cancelled/edited when the device's remembered name matches the requester, and an edit then claims it for that device; editing keeps id/status/created date, stamps `editedAt`, and takes links exactly as submitted with no Steam re-lookup); the public state strips the owner hash and flags your requests `mine`. At request time the server resolves the other stores for the same game (see Cross-platform below) and stores every real link found on the request.
- `api/owned-games.js` — per-voter owned VR games: list, add and remove entries, with the same VR-only gate as the Steam import (a Steam link is checked against Steam's store data, a Meta Quest link counts as VR, anything unverifiable is rejected).
- `api/ratings.js` — GET `/api/ratings?appid=<id>` or `?name=<game name>`: cached rating data (Steam % positive, review count, release year) for a game, used by the cards and details panels.
- `api/resolve.js` — GET `/api/resolve?link=<store URL>`: resolves a Steam or Meta Quest store link to the game's real name and details (the trailing numeric id is what the Meta store keys on; the slug is decoration). Used when a request or an owned-game add carries only one store link.
- `api/steam.js` — Steam account linking for per-voter owned games (link, unlink, import — see Steam account linking below). Until `STEAM_API_KEY` is set it answers `steam-not-configured`.
- `lib/dreamport.js` — Dreamport proxy (see Dreamport above), routed via `api/state.js`: `GET /api/state?dreamport=1` returns the slim Somnium catalogue, `POST /api/state?dreamport=exchange` `{ action: "exchange", code }` exchanges a one-time account handoff code. Nothing is stored or logged.
- `lib/steam.js` — shared Steam lookup (public suggest + app-details endpoints) used by `/api/search` and `/api/request`: live search results, and finding a Steam page for a requested game name. Only Steam's top suggest match is used, and only when the name matches — nothing is guessed.
- `lib/steamlink.js` — Steam OpenID account linking: verifies the Steam callback server-side (`check_authentication`) and HMAC-signs the voter/device binding. The site never sees a Steam password.
- `lib/state.js` — state shape, next-Sunday logic (Europe/London), results counting, passcode hashing (scrypt) and manage tokens (HMAC, 12-hour expiry), and the read/modify/write logic.
- `lib/http.js` — small JSON helpers. Note: Vercel's Node runtime already parses JSON request bodies and exposes them as `req.body` (the raw stream is then consumed), so `readJsonBody` checks `req.body` first and only falls back to reading the stream. This mattered during local testing — without it every POST arrived empty under `vercel dev`.
- `package.json` — declares `@vercel/blob` (v2). Run `npm install` after cloning so the functions can import it.

### Concurrency

Writes are read-modify-write with optimistic concurrency: read the blob's ETag, `put` with `ifMatch`, and on a conflict re-read and retry (up to 6 times). Vote mutations are keyed by device id, so a retried write re-applies the same vote and never double-counts it.

One Blob quirk worth knowing: the API sometimes returns a **weak ETag** (`W/"..."`) and sometimes a quoted strong ETag (`"..."`), but `put` with `ifMatch` only accepts the **bare hash**. `readBlob` therefore normalises the ETag (strips a leading `W/` and surrounding quotes) before it is used. Without this, the first write of a week succeeds and every later write fails with "ETag mismatch". This was found and fixed during local testing.

### Weekly rollover

When the next Sunday date changes, a new week starts with **last week's games, carried over unchanged** — including the "Other 💬" option, which the carry-over always keeps. The rollover happens at the end of Sunday, UK time (Monday 00:00 London) — that is when the votes reset. The vote page shows a live countdown to it (`resetAt` in `GET /api/state`), ticking every second and labelled in UK time; when it hits zero the page re-fetches state once so it rolls into the new week and starts counting to the following Sunday. Two exceptions, both set by the admin in Manage:
- **Approved requests** join next week's draft (approving a request adds it to the draft; pending requests are never added automatically).
- **An explicit next-week draft** (set via "Change the games" → next week's draft in Manage) wins over the carry-over for that week.

So a new week is: last week's games, plus approved requests, minus anything the admin removed. Past weeks are kept as their own blobs and listed in Manage (dates + results). The permissions, the admin passcode and its signing secret also carry over into the new week, so a new week never resets who can manage, see results, vote or request — in particular, admin-only modes stay usable after rollover.

**Early voting for next week**: `next-week.html` lets anyone vote on next Sunday's draft before the reset. The vote is stored in next week's own blob (`state-<next Sunday>.json`), seeded from this week's draft at first write — no second state model. When the reset rolls over, `readState` finds that blob and returns it as-is, so early votes are already that week's votes. "All votes made" is per-week state in that blob, so an early completing vote fires the email once and the rollover does not fire it again. If the admin changes the draft after early votes exist (approving a request or "Change the games"), `syncDraftToNextWeek` updates the next-week blob's games to match, keeping the early votes.

### Local cache only

localStorage is now just a cache/fallback (`vrpoll.state.cache.v1` holds the last fetched state, `vrpoll.device.v1` holds the device id). Pages fetch shared state on load, show a loading state, and say plainly if the shared results cannot be reached.

## "Other"

The poll's "Other" option is just **Other 💬**, always pinned last (vote page, next-week page, preview). Picking it reveals a suggestion box (greyed out until ticked); the suggestion saves with the vote and shows in the results and in "Copy my vote"/"Copy results". In the shared results (and in "Copy results"), the leading option in each question — game and Playing Sunday — carries a 👑 badge: "Majority" for a sole leader with more than half the voters, "Tied for the lead" when leaders share the top count, otherwise "Leading"; no badge when a group has no votes. An optional checkbox turns it into a game request for next week's poll (no duplicates). In Manage, "Other" is just an enable/disable switch — no Remove button, no store links, never deletable. It never gets a picture, trailer or store link: it is text-only, and `/api/media` refuses to resolve it by name ("Other" alone would match unrelated games like "The Other Side").

## Store search & game media (Steam / Meta Horizon)

- The games page has a search box (`/api/search?q=<name>`). Steam results come live from Steam's public store endpoints: cover/capsule art, price, short description and a trailer link (Steam serves trailers as DASH/HLS streams, so the trailer is a watch-on-Steam link, not an inline video). Each Steam result has a "Request this game" button that pre-fills the game-request form with the name and store link.
- Meta Horizon has no public search API — its search page is a JavaScript shell whose results load client-side, so no Meta results can be listed server-side. The search always returns a pre-filled "Search on Meta Horizon" link instead, and says so on the page. Nothing is faked.
- The vote page shows each poll game's Steam cover art and trailer link (`/api/media`), fetched server-side and cached in the Blob store (`media-cache.json`, 7-day TTL) so the stores aren't hit on every page load. A game with no Steam media keeps its plain text card — never a broken image. **The cover image and the trailer link both open the game's full store page** (Steam or Meta Horizon) — the store page is where the trailer, more pictures and the full details live.
- The "Copy my vote for WhatsApp" button copies your vote as one line of text (e.g. "Sunday VR (<date>) — I'm playing: Yes ✅, games: Dungeons of Eternity (DoE) 🏰"). A note under the button says so plainly: it doesn't post anything — paste the line into the WhatsApp group yourself — and it doesn't share anyone else's votes.
- If a store is unreachable, the search still returns the other store's results (or the Meta link) plus a plain note. No API keys, nothing paid.

## Steam account linking (owned games auto-import)

The "Games we own" section on the games page can auto-fill from a voter's Steam library:

- **Setup (once, for everyone):** one free Steam Web API key covers the whole site. Create it at https://steamcommunity.com/dev/apikey (sign in with any Steam account — it is instant, no approval wait), then set it as the `STEAM_API_KEY` env var in the Vercel project (Production) and redeploy. Until it is set, `/api/steam` answers `steam-not-configured` and the games page says so plainly. The key is never in the repo, never logged, and never sent to clients.
- **Each voter:** links their own Steam account in the "Link your Steam account" block — either "Sign in with Steam" (Steam OpenID 2.0: they log in on steamcommunity.com itself, this site never sees a Steam password; the callback is verified server-side with `check_authentication` and the voter/device binding is HMAC-signed) or by typing a SteamID64 / profile name. Their Steam profile's **Game details must be Public** (Steam → Profile → Edit Profile → Privacy Settings), or Steam's API returns no games at all — the page says so when that happens.
- **Import — VR only, no cap:** on link, the server reads the library via `IPlayerService/GetOwnedGames` (names + playtime, free games included), then checks every game against Steam's own store data (`appdetails?filters=categories`, one appid per request — multi-appid requests are rejected with a 400, verified live). A game is VR only when its store categories include a VR category ("VR Only" id 54, "VR Supported" id 53, "VR Support" id 31); anything else is left out, and a game whose VR status cannot be determined is left out too — never guessed. There is no per-voter cap: every VR game in the library is imported, most-played first. VR check results are cached in the Blob store (`vr-cache.json`, 30-day TTL), so a 200+ game library is checked across a few import rounds and the page auto-continues until the check is complete. Re-importing also purges old entries the check now finds to be non-VR. "Import / refresh my games" re-runs it; "Unlink Steam" removes the link but keeps the games already listed. Only the device that linked (or the admin) can import / unlink for that voter.
- **Free-to-play caveat:** Steam's API only reports a free-to-play game once it has been launched on Steam — so a free game (e.g. VRChat, Resonite) may be missing from an import until it is launched once on Steam and re-imported.
- **Display:** each voter's list shows a few games first — suggested games first, then games other voters own too, then the rest — with a "Show all N games" button for the full VR library. Remove only appears on a voter's games after that voter has picked their own name in the name picker (no name picked, no Remove buttons); the server still enforces it (voter name + adding device, or admin). Manual adds are VR-only too: a Steam link is checked against Steam's store data, a Meta Quest link counts as VR, and anything unverifiable is rejected. The list shows no VR badge — it is VR-only, so the badge was redundant.
- **The site owner's list is Manage-locked:** adding, removing, editing or importing for it needs Manage unlocked.
- **Hidden games:** hiding a game is done on the Steam account itself (Mark as Private); the site keeps a hidden list so a refresh will not bring a hidden game back.
- **Meta linking is not built:** Meta offers no public API for reading a Quest library, so there is nothing to connect to — the games page says so rather than faking it.

## Cross-platform games

A game can be on more than one store, and the site says so — but only from real links, never from a guess:

- **At request time** (`/api/request`), the server resolves the other stores for the same game name and stores every real link found on the request, so the vote page can show them too. Steam is searched by name (its top suggest match, only when the name matches — e.g. "Battlemarked" matches "Demeo x Dungeons & Dragons: Battlemarked"). Meta Horizon has no public search API, so a Meta link can only ever come from the request itself — it is never fabricated from a name. A failed store lookup never blocks the request; it just saves with the link(s) already known.
- **Approving a request** carries all its resolved store links into next week's draft game.
- **The badge rule:** a "🌐 Cross-platform" badge/line is shown only when the game's links cover **2+ distinct known stores** (Steam, Meta Quest, PlayStation). One store means one link and no cross-platform claim. It appears on the vote page cards, the games page cards, and the request lists (games page and Manage). Where a ⚠️ warning applies, it replaces the cross-platform line (see Details parity).
- Example: Dungeons of Eternity is genuinely on Steam and Meta Quest, so it shows both links and the badge. A Steam-only game shows just its Steam link, with no badge.

## Optional named voting

Votes are anonymous by default, but a voter can choose to attach their name:

- **Vote page:** an optional "Your name (optional)" field sits above the Vote button — a dropdown with "Stay anonymous" (the default), the names from the shared list, and "Type your own name…" which shows a free-text box. Voting with no name works exactly as before.
- **The name list lives in the shared state, never in the page code.** `lib/state.js` seeds it server-side when state is first created, and an existing week with no list stored gets the same defaults when it is read. The vote page reads the list from `/api/state` (`voterNames`). A voter typing a new custom name is auto-added to the list.
- **Manage → Voter names (admin-only):** the admin can add, remove and rename names (edit a name in place, then save). Edits persist in shared state and survive weekly rollover. Renaming or removing a name never changes votes already cast — a vote stores the name it was cast with as a plain string.
- **Storage & results:** the name is stored with that device's vote (`api/vote`, optional `name`), travels with a changed vote, and shows in the results next to that vote — each game and attendance row lists the names of the voters who picked it (anonymous voters just count as "Anonymous", and the names line only shows when at least one voter gave a name). A name is never shown unless the voter chose it, and votes cast before this feature stay anonymous.
- **Copy my vote for WhatsApp:** includes the chosen name first when there is one (e.g. "<name> — Sunday VR (<date>) — I'm playing: Yes ✅, games: …"), and omits it when anonymous.

Anonymous votes can also be moved between browsers with a voter ID (5 Dec 2026): after an anonymous vote is recorded, the vote page shows a code (`VR-XXXX-XXXX-XXXX`) with Copy and Download-as-file buttons and a note to save it — it is the only way to change that vote from another browser, and anyone holding it can change the vote. On a browser with no vote, picking "Stay anonymous" shows an "Already voted anonymously on another browser?" box: entering the code pulls the vote back into the form. The code is a random key with no name attached; the server stores only its SHA-256 hash (`anonHash` on the vote, see `lib/state.js` `makeAnonToken` / `normaliseAnonToken` / `hashAnonToken`), and the raw code is never logged or stored server-side. `GET /api/state?anonToken=<code>` returns that vote as `myVote`. The browser keeps the most recent code in localStorage (`vrpoll.anon.v1`) — a voter with codes for two different weeks keeps the other in the downloaded file and types it into the retrieve box.

## Email notifications

Email only — there are no WhatsApp notifications (that would need Meta's WhatsApp Business API, a business number, opt-in per recipient and paid template messages).

- **Manage → Email notifications (admin-only):** the admin adds/removes email addresses (up to 10, nothing pre-filled), then chooses which emails go out with six switches — a **master on/off** (off stops every notification email) plus one per kind:
  - **New vote** — sent when someone votes for the first time: who (name or Anonymous), their games and Yes/Maybe/No, plus the current tally.
  - **Vote changed** — same, when an existing voter changes their vote.
  - **All votes made** — sent once per week, when every name on the **Required voters** list (see below) has voted.
  - **New game request** — sent as soon as someone requests a game: the game name, who suggested it and any note, the store links, and a link to Manage to approve or reject it.
  - **Saturday reminder** — sent Saturday evening before the next poll (~19:00 Paris; see the cron note below): next week's draft games and any requests still waiting for approval.
  - **Language request** — sent when someone requests a new site language (default ON; the request is stored in Manage either way).
  - **Translation feedback** — sent when someone reports a translation issue (default ON; stored in Manage either way).
  Each switch controls only its own email. All default ON.
- **Per-voter email notifications (Ben, 13 Dec 2026):** anyone voting can optionally leave an email address on the vote form (both vote pages) and choose what to be emailed about: **confirmation of their own vote and any changes** (the only one **on by default** when an email is given), **new votes received**, **next week's vote opens**, and **all required voters have submitted** (all off by default, explicit opt-in only). Preferences are stored server-side with the vote identity (name / anonymous-code hash / device), carried across weeks, never shown publicly; the admin can see who left an address and their preferences in Manage (admin-token-only list, Ben 13 Dec 2026), and removed when the vote is deleted or the unsubscribe link in every email is used. Subscriber emails are sent individually with an unsubscribe link; duplicates are avoided (your own vote gets a confirmation, not a "new vote" email; all-required folds into the confirmation when both apply). "Next week's vote opens" is sent by a daily Vercel Cron at 00:05 UTC (00:05 UK in winter, 01:05 BST in summer — just after the Monday 00:00 UK rollover either way, within Hobby's once-a-day cron limit), Monday-only in London time with a once-per-week marker so repeats are impossible; the opportunistic first-visit call remains as a fallback. Emails are in English. Manage has one unified Email notifications section (admin token required): admin alert addresses + switches, the admin's own vote-notification preferences with the address picked from the alert list (no second email field, one shared record keyed by email, so saving in Manage updates the vote form and vice versa), and a read-only list of every voter's email preferences. Defaults in Manage are the same (confirmation shown on, the rest off, nothing saved until Save). De-duplication by address means nobody gets two emails for the same event: a voter confirmation replaces the admin new-vote/vote-changed/all-votes copies to that address, and personal new-votes/all-required subscriptions skip addresses the admin route already emailed.
- **Manage → Required voters (admin-only):** a separate editable list (add/remove names, stored in shared state, never hard-coded) that defines "All votes made". The admin picks the required voters from the existing voter names (no free-text). The email fires once per week when every name on the list has voted; anonymous votes never count. Editing the list changes the definition from then on — if the list stops being complete, the flag clears and the next vote that completes it fires again.
- **Sending:** [Resend](https://resend.com) (transactional email, free tier), called server-side from `/api/request` and `/api/remind` (`lib/notify.js`). A failed or skipped send never blocks the request or the reminder — it just doesn't send.
- **Setup (Ben, once):** sign up free at resend.com and add the API key in Vercel — project → Settings → Environment Variables → **`RESEND_API_KEY`** (Production scope) — then redeploy. Until the key is set, Manage shows a clear "Email notifications are off" note with these exact instructions, and no emails are sent. No key or email address is hardcoded anywhere; Ben adds his own addresses in Manage.
- **Sender:** by default `Sunday VR <onboarding@resend.dev>`. Resend's onboarding sender only delivers to the Resend account owner's own address until a domain is verified — to email other addresses, verify a domain in Resend and set the optional **`RESEND_FROM`** env var (e.g. `Sunday VR <poll@yourdomain.com>`).
- **Crons:** `vercel.json` schedules `/api/remind?job=next-week-open` daily at **00:05 UTC** (Monday-gated in London time, see above) and `/api/remind` Saturdays at **18:00 UTC** — 19:00 Paris in winter (CET), 20:00 in summer (CEST), because Vercel cron is UTC-only and can't follow daylight saving. If **`CRON_SECRET`** is set in Vercel, the endpoint requires `Authorization: Bearer <CRON_SECRET>` (Vercel sends this for cron runs when the var is set); without it the Saturday endpoint is open but only ever emails the admin-configured addresses, and the next-week-open job requires Vercel's cron headers, is Monday-only, and can only email opted-in subscribers once per week. There is also a **Send test email** button in Manage (admin-only) to check the setup works.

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
- **Vote** — when Admin only, `/api/vote` returns 401 without a valid admin token. The Sunday 12:00 UK deadline still applies in both cases. An unlocked admin's browser sends its token automatically, so Ben can still vote while voting is admin-only.
- **Requests** — when Not allowed, the request form on the games page is disabled and `/api/request` returns 403 `requests-disabled`. Existing requests stay visible.

**The admin is whoever holds the passcode.** Only an unlocked admin can change the permissions (on the Manage page, in the Permissions panel, once unlocked) and only an unlocked admin can change the passcode. The current permissions are shown plainly on the Manage page for everyone.

**First run (Ben, once):** open Manage after the site is deployed. It will say no passcode is set yet — choose a passcode (at least 4 characters, pick something long) and confirm it. That is the only time a passcode is set; after that the page asks for it each session. The passcode is stored as a **salted scrypt hash** inside the Blob state — never in plain text, never in the repo. The unlock token lives in `sessionStorage` only, so closing the tab locks Manage again.

**Normal use:** open Manage, enter the passcode, click Unlock. The page stays unlocked for that tab session (token valid 12 hours). Use Lock to lock it again. While unlocked, the Permissions panel lets you change the permissions and the admin passcode.

**Guessing protection:** after 5 wrong passcode guesses, unlocking is locked out for 15 minutes (the server answers `too-many-attempts`). A correct passcode resets the count. Voting and viewing results are never affected — only passcode unlocking is throttled.

**Unlock Manage with Dreamport:** Manage has an "Unlock with Dreamport" button. It sends you to Dreamport to login (passkey, Steam or password), then back with a one-time code. The first time, enter the Manage passcode once to link that Dreamport account. After that, only that linked account unlocks Manage this way; any other Dreamport account is refused. The passcode always still works. In Manage (unlocked) you can link a different Dreamport account or unlink it. Only a hash of the Dreamport account id is stored, and the link carries across weeks.

**Changing the passcode:** unlock as admin, then use "Change the admin passcode" on the Manage page. No one else can change it.

**Reset (if the passcode is forgotten):** there is no "forgot passcode" — delete it from the stored state instead:
1. Open the Vercel dashboard → the `vr-multiplayer-poll` project → Storage → `vr-poll-state` Blob store → Blob browser.
2. Open the current week's blob, e.g. `state-<next-Sunday>.json` (and any other week blobs that have a passcode set).
3. Delete the whole `passcode` field from the JSON (leave the rest untouched) and save. The next Manage visit will offer first-run setup again.
4. Note: deleting the passcode does **not** delete votes, games or requests — only the passcode field. (Deleting the entire blob would wipe that week's votes.)

## Languages

Every page has a language selector (🌐 Language, under the nav). English is the default and the reference version; choosing another language remembers it in localStorage (`vrpoll.lang.v1`, shared across pages, no cookies) and translates the page in place via `i18n.js` + dictionaries in `i18n/<code>.json` keyed by the English string. Languages: French, Spanish, German, Italian, Portuguese, Dutch, Polish, Ukrainian, Russian, Arabic (RTL), Hindi, Turkish, Simplified Chinese, Japanese, Korean, Swedish. Translations were produced with AI help and may not be perfectly accurate — a notice under the selector always says so: a warning in the chosen language (plus English) when it isn't English, and in English when English is selected. The notice also says the VR session itself (voice chat in party/game) is in English only, whatever site language is chosen. Game titles and people's names stay as they are; anything untranslated falls back to English. To add or fix a translation, edit the JSON dictionary — no code change needed. A "Your language missing? Request it" form sits by the selector: submissions (honeypot + rate limit + length caps) are stored in state (`languageRequests`, shown in Manage under Manage votes, never in the public state response) and emailed to the notification recipients via Resend with a ready-to-paste prompt for adding the language. A "Translation issue? Tell me" form next to it works the same way (`type: "feedback"`, language prefilled, page recorded) and emails a ready-to-paste fix prompt.

## Deploy notes

- Vercel project `vr-multiplayer-poll`, team `benjamin-jobs-projects`. The Blob store `vr-poll-state` is already connected (env vars `BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY` on Production/Preview/Development). The repo is public; the Blob store stays private.
- Deploys come from the local working copy: `vercel deploy --prod` from this directory deploys pages + functions + the image files. GitHub pushes do not auto-deploy.
- **Email notifications need `RESEND_API_KEY`** (see Email notifications above). Optional: `RESEND_FROM` (sender address), `CRON_SECRET` (protects `/api/remind`). **Steam linking needs `STEAM_API_KEY`** (see Steam account linking above). Add them in Vercel → Settings → Environment Variables, then redeploy.
- **Do not commit or push `.env.local`, `.vercel/` or `node_modules/`** — they hold real credentials / local state and are gitignored. The five image files (`preview.jpg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png`) live in the repo root, so GitHub-triggered redeploys keep them.
- Local run: `npm install`, then `vercel dev` (needs the Blob env vars in `.env.local`, which is gitignored — never commit it).


## Storage (27 Dec 2026)

State lives in Cloudflare D1 via the `benjob-state` Worker
(https://benjob-state.benjamin-job.workers.dev), free tier, signed
requests (`CF_STATE_URL` / `CF_STATE_NS` / `CF_STATE_PRIVATE_KEY`
env). This replaced Vercel Blob after the Hobby Blob advanced
operations quota suspended every store for ~30 days. The old Blob
stores are untouched: on a Cloudflare miss the code tries one Blob
read and imports it, so unrecreated keys recover when Blob access
resumes (~26 Jan 2027). Weekly poll state, Dreamport accounts and the
game list are the exception: they are never imported whole, only
merged by the recovery job (see `RECOVERY.md`). Older poll weeks are
therefore not imported. Do not delete the Blob stores.

## Blob recovery merge (automatic, Jan 2027)

The daily cron also runs `lib/recovery.js`: while the old Vercel Blob store is suspended it does nothing; once access resumes (~26 Jan 2027) it merges the newest pre-suspension week into the current Cloudflare state (current data wins conflicts; old voter names, owned games, Steam links, subscriptions, pending requests and, if never reset, the Manage passcode/Dreamport-admin link are restored), backs up both sides in Cloudflare, then writes a done-marker so it never repeats. Past-week votes are never merged into a new week.
