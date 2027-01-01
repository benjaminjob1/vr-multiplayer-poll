/* Sunday VR Poll — shared state, stored as JSON in the Vercel Blob store.
   One blob per week, keyed by the next-Sunday date: state-YYYY-MM-DD.json.
   The store is private; only these server functions can read/write it
   (Vercel OIDC credentials, BLOB_STORE_ID). Nothing here runs in the browser.

   Concurrency: every write is read-modify-write with optimistic
   concurrency — head/get the blob's ETag, then put with ifMatch. On a
   precondition failure (someone else wrote first) we re-read and retry
   up to 6 times. Vote mutations are keyed by deviceId, so a retried
   write re-applies the same vote and never double-counts it. */
"use strict";

const crypto = require("node:crypto");
const { get, put, head, list } = require("./cfstore");
const { unionTombstones } = require("./tombstones");

const ATTENDANCE = ["Yes ✅", "Maybe 🤷", "No ❌"];
const POLL1_QUESTION = "🎮 What VR game?";
const MAX_RETRIES = 6;

const OTHER_GAME = {
  line: "Other 💬",
  tag: "Your call",
  blurb:
    "Something else entirely? Type your suggestion below — it shows in the results with your vote.",
  links: [],
};

// "Other" is matched by name, never by its exact line: the line was
// renamed 29 Nov 2026 from "Other (comment below) 💬" to "Other 💬",
// and votes / stored games from before the rename still carry the
// old line. isOtherLine() recognises either form (parenthetical and
// emoji stripped), and normaliseOtherLine() rewrites the old line to
// the current one wherever games or votes are read — so an old vote
// still counts under "Other" and the weekly carry-over keeps one
// "Other" option, never two.
function isOtherLine(line) {
  const t = String(line || "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return t === "other";
}
function normaliseOtherLine(line) {
  return isOtherLine(line) ? OTHER_GAME.line : line;
}
// A voter's own suggestion for the "Other" option: free text, trimmed
// to one line, at most 120 characters (same cap as a game name).
// Blank stays blank — a suggestion is never required to vote Other.
const MAX_OTHER_SUGGESTION = 120;
function cleanOtherSuggestion(text) {
  if (typeof text !== "string") return "";
  return text.trim().replace(/\s+/g, " ").slice(0, MAX_OTHER_SUGGESTION);
}

/* Dreamport picks (27 Dec 2026, made separate options the same
   day at Ben's request): a Dreamport game is its own voting
   option, distinct from the normal poll option for the same game.
   Ticking "Beat Saber via Dreamport" does not pick normal Beat
   Saber, and vice versa; a voter happy with either ticks both,
   and each is counted separately in the results. A vote may
   consist of Dreamport picks alone. Each pick is { line, id,
   name }: line is the matching poll line when the game is also in
   this week's poll (kept for display/linkage only, it no longer
   gates the pick), id is the Dreamport catalogue id (a slug) and
   name the catalogue name for display. At most 20 picks, one per
   catalogue id, so several Dreamport games not in the poll can be
   picked at once (previously they all funnelled through the one
   "Other" suggestion). The server does not check the id against
   the live catalogue: a slug-shaped id with a name is enough, and
   a stale id simply links nowhere useful on Dreamport. Picks cast
   under the old tick-box model keep counting: their normal line
   was picked at the time, so they show in both counts until the
   voter changes their vote. */
const MAX_DREAMPORT_PICKS = 20;
const DREAMPORT_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function cleanDreamportPicks(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id || id.length > 80 || !DREAMPORT_ID_RE.test(id) || seen.has(id)) continue;
    const name = cleanOtherSuggestion(entry.name);
    if (!name) continue;
    const rawLine = typeof entry.line === "string" ? entry.line : entry.game;
    const line = typeof rawLine === "string" ? normaliseOtherLine(rawLine.trim()) : "";
    seen.add(id);
    out.push({ line, id, name });
    if (out.length >= MAX_DREAMPORT_PICKS) break;
  }
  return out;
}

/* ---------- Ben & NeonOtter picks order (server-side, shared) ----------
   The games page's "Ben & NeonOtter picks" sort is a hand-picked
   order, curated by Ben with AI input (NeonOtter). It lives in the
   shared state as `benPicksOrder` so a bump (see bumpBenPick) shows
   the same for everyone, and it survives the weekly rollover like
   voterNames. The default is the order on the games page (Ben, 29
   Nov 2026): DoE, Battlemarked, Resonite, Walkabout, Into the
   Radius 2, Contractors, VRChat, Keep Talking, Green Hell VR, Beat
   Saber, Puzzling Places, Arizona Sunshine 2, After the Fall,
   Cook-Out, Zero Caliber 2. SUGGESTION_NAMES is the full suggested
   list — only used to validate a bump target, never to filter a
   stored order (a stored name must never be silently dropped if
   the suggestions drift). */
const DEFAULT_BEN_PICKS_ORDER = [
  "Dungeons of Eternity",
  "Demeo x Dungeons & Dragons: Battlemarked",
  "Resonite",
  "Walkabout Mini Golf",
  "Into the Radius 2",
  "Contractors",
  "VRChat",
  "Keep Talking and Nobody Explodes",
  "Green Hell VR",
  "Beat Saber",
  "Puzzling Places",
  "Arizona Sunshine 2",
  "After the Fall",
  "Cook-Out: A Sandwich Tale",
  "Zero Caliber 2",
];
const SUGGESTION_NAMES = [
  "Dungeons of Eternity",
  "Demeo x Dungeons & Dragons: Battlemarked",
  "Walkabout Mini Golf",
  "Among Us 3D",
  "Demeo",
  "After the Fall",
  "Gorilla Tag",
  "VRChat",
  "Pavlov",
  "Population: One",
  "Breachers",
  "Eleven Table Tennis",
  "Keep Talking and Nobody Explodes",
  "Contractors",
  "Resonite",
  "Ancient Dungeon",
  "IRONSTRIKE",
  "Arizona Sunshine 2",
  "Ghosts of Tabor",
  "Cook-Out: A Sandwich Tale",
  "Racket Club",
  "ForeVR Bowl",
  "Zero Caliber 2",
  "Elven Assassin",
  "Green Hell VR",
  "Puzzling Places",
  "Beat Saber",
  "Into the Radius 2",
  "PAYDAY: Aces High",
  "Legendary Tales",
  "Age of Mythology",
  "Assetto Corsa",
  "Black Ops 2",
  "Fallout 2",
  "GTA Vice City",
  "Halo",
  "Metroid Prime",
  "Phasmophobia",
  "Quake 3",
  "Skyrim",
  "World of Warcraft",
  "Minecraft: Java Edition",
  "Half-Life: Alyx",
  "Killing Floor 2",
  "Roboquest VR",
  "I Am Your Beast VR",
  "FlatOut 4 VR",
  "WRATH: Aeon of Ruin VR",
  "VRacer Hoverbike",
  "Trombone Champ",
  "Black Ops III Zombies",
  "Half-Life 2",
  "Euro Truck Simulator 2",
  "Jump Space",
];
// Clean a stored benPicksOrder: trimmed strings, de-duplicated
// (case-insensitive, first spelling kept), at most 40 entries.
// Missing / empty / invalid input falls back to the default order.
function cleanBenPicksOrder(input) {
  if (!Array.isArray(input) || !input.length) return [...DEFAULT_BEN_PICKS_ORDER];
  const out = [];
  const seen = new Set();
  for (const n of input) {
    if (typeof n !== "string") return [...DEFAULT_BEN_PICKS_ORDER];
    const v = n.trim();
    if (!v || v.length > 120) return [...DEFAULT_BEN_PICKS_ORDER];
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= 40) break;
  }
  return out.length ? out : [...DEFAULT_BEN_PICKS_ORDER];
}
// Canonical suggestion spelling for a name (exact, else
// case-insensitive), or null when it is not a suggested game.
function canonicalSuggestionName(name) {
  if (typeof name !== "string") return null;
  const v = name.trim();
  if (!v) return null;
  const exact = SUGGESTION_NAMES.find((n) => n === v);
  if (exact) return exact;
  return SUGGESTION_NAMES.find((n) => n.toLowerCase() === v.toLowerCase()) || null;
}
// Move a game to position 10 (index 9 — the last slot shown in the
// collapsed top 10) of the Ben & NeonOtter picks order, without
// displacing the top favourites: the first nine stay exactly where
// they were, and everything from position 10 on shifts down one.
// Already at position 10 → unchanged. A game not in the order is
// inserted there (the order grows by one).
function bumpBenPick(order, name) {
  const canonical = canonicalSuggestionName(name);
  if (!canonical) return cleanBenPicksOrder(order);
  const list = cleanBenPicksOrder(order).filter((n) => n.toLowerCase() !== canonical.toLowerCase());
  list.splice(9, 0, canonical);
  return list;
}

/* ---------- Protected voter: Benjamin Job ----------
   Ben's own owned-games list is passcode-gated (29 Nov 2026): adding,
   removing, editing, or Steam-importing into it needs the Manage
   unlock token, like the bump button. Other voters' lists keep the
   existing name-picker + device gate. Matched case-insensitively on
   the canonical voter-name spelling. */
function isProtectedVoter(name) {
  return String(name || "").trim().toLowerCase() === "benjamin job";
}

const DEFAULT_GAMES = [
  {
    line: "Dungeons of Eternity (DoE) 🏰",
    tag: "Co-op dungeon crawler",
    blurb:
      "Procedurally generated dungeons, swords, bows and magic. Team up, clear rooms, grab the loot and try not to die horribly — the classic Sunday run.",
    links: [
      { label: "Steam", url: "https://store.steampowered.com/app/3189340?ref=uploadvr.com" },
      { label: "Meta Quest", url: "https://www.meta.com/experiences/6341779295861881/" },
    ],
  },
  {
    line: "Battlemarked (Demeo x D&D) ⚔️",
    tag: "Turn-based tabletop tactics",
    blurb:
      "Demeo's tabletop battles with a D&D flavour. Move your heroes around the board, plan the turn, roll the dice — thinky and tactical rather than frantic.",
    links: [
      { label: "Meta Quest", url: "https://www.meta.com/en-gb/experiences/demeo-x-dungeons-dragons-battlemarked/7239148276178939/" },
      { label: "PlayStation", url: "https://store.playstation.com/en-gb/concept/10014283" },
    ],
  },
  {
    line: "Walkabout Mini Golf",
    tag: "Mini golf \u00b7 up to 8 players",
    blurb: "Beautiful mini-golf courses with realistic physics \u2014 easy to pick up, and a full group of eight can play a round together.",
    links: [
      { label: "Steam", url: "https://store.steampowered.com/app/1408230/Walkabout_Mini_Golf_VR/" },
      { label: "Meta Quest", url: "https://www.meta.com/en-gb/experiences/walkabout-mini-golf/2462678267173943/" },
    ],
  },
  {
    line: "After the Fall",
    tag: "Co-op zombie shooter \u00b7 up to 4 players",
    blurb: "Frozen post-apocalyptic LA, hordes of Snowbreed, and a full squad of four \u2014 intense co-op shooting.",
    links: [
      { label: "Steam", url: "https://store.steampowered.com/app/751630/After_the_Fall/" },
      { label: "Meta Quest", url: "https://www.meta.com/experiences/after-the-fall/2160364850746031/" },
    ],
  },
  {
    line: "Green Hell VR",
    tag: "Survival co-op \u00b7 up to 4 players",
    blurb: "The deepest survival game in VR \u2014 crafting, base-building and a 10\u201315 hour jungle story, a totally different genre for the list.",
    links: [
      { label: "Steam", url: "https://store.steampowered.com/app/1782330/Green_Hell_VR/" },
      { label: "Meta Quest", url: "https://www.meta.com/experiences/green-hell-vr/3815577785147028/" },
    ],
  },
  {
    line: "Into the Radius 2",
    tag: "Survival shooter \u00b7 co-op up to 4 on Steam, 2 on Quest",
    blurb: "Survive the Pechorsk anomaly \u2014 scavenge, clean and assemble your weapons, and explore with a friend. Each platform has its own lobbies, so the group needs to be on the same store.",
    links: [
      { label: "Steam", url: "https://store.steampowered.com/app/2307350/Into_the_Radius_2/" },
      { label: "Meta Quest", url: "https://www.meta.com/experiences/into-the-radius-2/6605328856182465/" },
    ],
  },
  OTHER_GAME,
];
/* Recovery seed (27 Dec 2026): the Vercel Blob suspension forced a
   move to Cloudflare with an empty store, so the poll fell back to
   the old 2-game default. The real carried-over list (last vote
   tally email, 13 Dec 2026) is the 7 games above. A stored state
   that is exactly the old fresh default (2 games + Other, default
   voter names, no passcode) is that empty-store fallback, so
   normaliseState expands it to the recovered list and names.
   Once Ben sets a passcode or edits games/names it never triggers. */
const OLD_FRESH_GAME_LINES = ["Dungeons of Eternity (DoE) \ud83c\udff0", "Battlemarked (Demeo x D&D) \u2694\ufe0f", OTHER_GAME.line];
const RECOVERED_VOTER_NAMES = ["Benjamin Job", "Gareth Job", "Andrew", "Harry Job", "Ashley Job", "Charles"];

// The "Other" option is a permanent part of the poll, not a game choice:
// the automatic weekly carry-over always keeps it in the draft. An
// explicit admin draft is respected as-is (if the admin deliberately
// removed Other from the draft, it stays removed for that week).
function ensureOtherOption(games) {
  const list = cloneGames(games);
  if (!list.some((g) => /^\s*other\b/i.test(g.line || ""))) {
    list.push({ ...OTHER_GAME, links: [] });
  }
  return list;
}

/* ---------- Dates (Europe/London: the group plays Sundays 10:00 UK) ---------- */
function londonParts(date) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  return {
    year: +parts.year,
    month: +parts.month,
    day: +parts.day,
    hour: +parts.hour % 24,
    minute: +parts.minute,
    second: +parts.second,
  };
}
// UTC timestamp of a given London wall-clock time.
function londonWallToUtc(year, month, day, hour, minute) {
  // Guess UTC, then correct by the London offset at that guess (twice: stable).
  let guess = Date.UTC(year, month - 1, day, hour, minute);
  for (let i = 0; i < 2; i++) {
    const p = londonParts(new Date(guess));
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    guess -= asUtc - Date.UTC(year, month - 1, day, hour, minute);
  }
  return guess;
}
function nextSundayKey(now = new Date()) {
  const p = londonParts(now);
  const today = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const dow = today.getUTCDay(); // 0 = Sunday
  const add = (7 - dow) % 7;
  const sunday = new Date(today);
  sunday.setUTCDate(today.getUTCDate() + add);
  const y = sunday.getUTCFullYear();
  const m = String(sunday.getUTCMonth() + 1).padStart(2, "0");
  const d = String(sunday.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function sundayDateStr(weekKey) {
  const [y, m, d] = weekKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
// The week after the current one: the next Sunday key + 7 days.
// Early votes for next week live in this week's blob (see
// resolveTargetWeek), seeded from this week's draft at first write —
// so when the reset rolls over, the blob is already there with the
// early votes in it, and it becomes the main poll untouched.
function nextWeekKey(now = new Date()) {
  const [y, m, d] = nextSundayKey(now).split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 7));
  const yy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(next.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
// Which week a client-supplied week key may address: the current week
// (null/undefined, or the current key) or next week — nothing else.
// Returns the canonical key, or null when the request is for any
// other week (past weeks, or further ahead than next week).
function resolveTargetWeek(requested, now = new Date()) {
  if (requested === null || requested === undefined || requested === "") return nextSundayKey(now);
  if (typeof requested !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(requested)) return null;
  const current = nextSundayKey(now);
  if (requested === current) return current;
  if (requested === nextWeekKey(now)) return requested;
  return null;
}
function poll2Question(weekKey) {
  const now = new Date();
  const p = londonParts(now);
  const today = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const [y, m, d] = weekKey.split("-").map(Number);
  const sunday = new Date(Date.UTC(y, m - 1, d));
  const diffDays = Math.round((sunday - today) / 86400000);
  const when = diffDays === 0 ? "today" : diffDays === 1 ? "tomorrow" : "on Sunday";
  return `🎯 Sunday VR - playing ${when}, ${sundayDateStr(weekKey)}?`;
}
// Sunday 12:00 London for the given week key, as a UTC timestamp.
// Voting closes at midday UK (changed from 10:00 UK, 29 Nov 2026) —
// the session itself still starts at 10:00 UK. The weekly reset is
// separate: end of Sunday, UK time (Monday 00:00 London).
function votingDeadlineMs(weekKey) {
  const [y, m, d] = weekKey.split("-").map(Number);
  return londonWallToUtc(y, m, d, 12, 0);
}
// Weekly reset: end of Sunday, UK time — Monday 00:00 London after the
// Sunday in the week key. This is the exact moment nextSundayKey()
// rolls over to the following Sunday, so a new week (fresh votes, next
// week's draft games) starts then. In winter that's 01:00 Paris; in
// summer (BST) it's 01:00 Paris too — London midnight is always the
// boundary, never Paris midnight.
function weekResetMs(weekKey) {
  const [y, m, d] = weekKey.split("-").map(Number);
  const monday = new Date(Date.UTC(y, m - 1, d + 1));
  return londonWallToUtc(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 0, 0);
}
// Day of week in London (0 = Sunday ... 1 = Monday), for the
// Monday-rollover cron gate.
function londonDayOfWeek(now = new Date()) {
  const p = londonParts(now);
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}
function isVotingOpen(weekKey, now = new Date()) {
  return now.getTime() < votingDeadlineMs(weekKey);
}

/* ---------- Voter names (optional named voting) ----------
   The default name list lives ONLY here, in the shared server state —
   never hard-coded in the frontend. The vote page reads it from
   /api/state and Manage edits it (set-voter-names). A vote stores the
   name the voter chose as a plain string, so renaming or removing a
   name from the list never changes votes already cast. */
const DEFAULT_VOTER_NAMES = ["Benjamin Job", "Gareth Job", "Andrew", "Harry Job"];
// Required voters: the separate list that defines "all votes made".
// Default (set by Ben, 29 Nov 2026): just Gareth Job and Andrew —
// NOT the full voter-name dropdown list. It is its own list in Manage
// and editing it changes what "all votes made" means. Anonymous votes
// never count toward it.
const DEFAULT_REQUIRED_VOTERS = ["Gareth Job", "Andrew"];
// The pre-29-Nov default was the full four-name list; states saved
// with exactly that list are migrated to the new default on read (see
// normaliseState) — Ben never edited the list himself, so an exact
// match can only be the old default, not a deliberate choice.
const OLD_DEFAULT_REQUIRED_VOTERS = [...DEFAULT_VOTER_NAMES];
const MAX_VOTER_NAMES = 20;
function cleanVoterName(name) {
  if (typeof name !== "string") return null;
  const v = name.trim();
  if (!v || v.length > 80) return null;
  return v;
}

/* Anonymous voter IDs (Ben, 5 Dec 2026): an anonymous vote can be
   moved to another browser with a code the voter saves, without ever
   attaching a name. The code is a random key — `VR-XXXX-XXXX-XXXX`
   over an unambiguous alphabet (no 0/O, 1/I/l) — and the server
   stores only its SHA-256 hash (`anonHash` on the vote). The raw
   code is returned to the voter once, at vote time, and is never
   logged or stored server-side; anyone holding the code can change
   that vote, exactly like knowing the name of a named vote. */
const ANON_TOKEN_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function makeAnonToken() {
  const bytes = crypto.randomBytes(12);
  let groups = ["", "", ""];
  for (let i = 0; i < 12; i++) groups[Math.floor(i / 4)] += ANON_TOKEN_CHARS[bytes[i] % ANON_TOKEN_CHARS.length];
  return "VR-" + groups.join("-");
}
// Canonical form of a voter-typed code: upper-case, dashes/spaces
// stripped, optional "VR" prefix dropped, re-grouped. Anything that
// is not 12 code characters after that is not a token (null).
function normaliseAnonToken(input) {
  if (typeof input !== "string") return null;
  let t = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  // Full code with its "VR" prefix is 14 characters; the bare 12
  // are used as-is (a bare body may itself start with "VR", so the
  // prefix is only stripped at length 14, never at length 12).
  if (t.length === 14 && t.startsWith("VR")) t = t.slice(2);
  if (t.length !== 12) return null;
  if ([...t].some((c) => !ANON_TOKEN_CHARS.includes(c))) return null;
  return "VR-" + t.slice(0, 4) + "-" + t.slice(4, 8) + "-" + t.slice(8, 12);
}
function hashAnonToken(input) {
  const norm = normaliseAnonToken(input);
  if (!norm) return null;
  return crypto.createHash("sha256").update(norm).digest("hex");
}
// A stored hash is only ever a 64-char lowercase hex digest;
// anything else (old data, junk) reads as "no token".
function cleanAnonHash(hash) {
  return typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash) ? hash : "";
}
function cleanVoterNames(input) {
  if (!Array.isArray(input)) return null;
  if (input.length > MAX_VOTER_NAMES) return null;
  const out = [];
  const seen = new Set();
  for (const n of input) {
    const v = cleanVoterName(n);
    if (v === null) return null;
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}
// One-time migration (29 Nov 2026): a saved Required voters list that
// is exactly the old four-name default becomes the new default
// ["Gareth Job", "Andrew"]. A list Ben edited himself (any other
// contents, including the old names in a different order or with
// additions) is left untouched.
function migrateRequiredVoters(input) {
  const list = Array.isArray(input)
    ? cleanVoterNames(input) || [...DEFAULT_REQUIRED_VOTERS]
    : [...DEFAULT_REQUIRED_VOTERS];
  if (
    list.length === OLD_DEFAULT_REQUIRED_VOTERS.length &&
    list.every((n, i) => n === OLD_DEFAULT_REQUIRED_VOTERS[i])
  ) {
    return [...DEFAULT_REQUIRED_VOTERS];
  }
  return list;
}
// Keep only required voters that exist in the voter-name list, in the
// list's order, de-duplicated. A required name removed from the voter
// names stops counting toward "all votes made" (Ben, 29 Nov 2026:
// Required voters are only selectable from names that already exist).
// Matching is case-insensitive; the canonical spelling kept is the one
// in the voter-name list. (Added 29 Nov 2026: the call in
// normaliseState and the export below referenced this function before
// it existed, which crashed every API route on load.)
function filterRequiredVotersToVoterNames(required, voterNames) {
  const byLower = new Map();
  (Array.isArray(voterNames) ? voterNames : []).forEach((n) => {
    const k = String(n).trim().toLowerCase();
    if (k && !byLower.has(k)) byLower.set(k, String(n).trim());
  });
  const out = [];
  (Array.isArray(required) ? required : []).forEach((n) => {
    const k = String(n).trim().toLowerCase();
    if (byLower.has(k) && out.indexOf(byLower.get(k)) === -1) out.push(byLower.get(k));
  });
  return out;
}
// Add a voter name to the list if it is not already there (Ben,
// 29 Nov 2026: a first-time custom voter becomes a listed voter).
// Matching is case-insensitive on the trimmed name; blank names and
// names already present (in any casing) are never added. Returns the
// new list, or the original list unchanged when nothing was added.
// The canonical spelling kept is the one already listed, or the name
// as typed for a genuinely new voter.
function addVoterNameIfNew(list, name) {
  const v = cleanVoterName(name);
  if (v === null) return list;
  const names = Array.isArray(list) ? list.slice() : [];
  if (names.some((n) => String(n).trim().toLowerCase() === v.toLowerCase())) return list;
  if (names.length >= MAX_VOTER_NAMES) return list;
  names.push(v);
  return names;
}

/* ---------- Per-voter owned games ----------
   ownedGames: { "<voter name>": [{ name, link, deviceId, addedAt }] }.
   A voter lists the VR games they own, so the group can see at a
   glance who already has a game before voting for it. Stored in the
   shared state and carried across weekly rollovers like voterNames
   (ownership is not a per-week fact). deviceId is server-side only:
   it decides who may remove an entry (the device that added it, or
   an admin) and is never sent to clients. Links are validated as
   http(s) URLs only — never invented; a game with no link is fine. */
// No per-voter cap on owned games (Ben, 29 Nov 2026): the old 30-game
// cap cut Ben's Steam library short, so the limit is gone entirely.
// MAX_OWNED_GAMES_PER_VOTER is kept (as Infinity) only so existing
// callers that reference it keep working.
const MAX_OWNED_GAMES_PER_VOTER = Infinity;
const MAX_OWNED_GAME_NAME = 120;
const MAX_OWNED_GAME_LINKS = 6;
// One game can carry several store links (Steam + Meta, ... — Ben,
// 29 Nov 2026). Accepts an array of URL strings / { url } objects
// plus the legacy single `link` string; returns de-duplicated
// [{ url, label }] (at most 6), or null when any supplied link is
// not a valid http(s) URL. A game with no links at all is fine.
function cleanOwnedLinks(input) {
  const raw = [];
  if (Array.isArray(input.links)) {
    for (const l of input.links) {
      if (typeof l === "string") raw.push(l);
      else if (l && typeof l.url === "string") raw.push(l.url);
      else return null;
    }
  }
  if (typeof input.link === "string" && input.link.trim()) raw.push(input.link.trim());
  const seen = new Set();
  const out = [];
  for (const u of raw) {
    const url = String(u).trim();
    if (!url || !isHttpUrl(url) || url.length > 500) return null;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ url, label: storeLabelForUrl(url) });
  }
  if (out.length > MAX_OWNED_GAME_LINKS) return null;
  return out;
}
function cleanOwnedGame(input) {
  if (!input || typeof input !== "object") return null;
  if (typeof input.name !== "string" || !input.name.trim() || input.name.length > MAX_OWNED_GAME_NAME) return null;
  const links = cleanOwnedLinks(input);
  if (links === null) return null;
  const link = links.length ? links[0].url : "";
  const out = { name: input.name.trim(), link, links };
  // Optional provenance, set only by the server-side Steam import (never
  // trusted from a client add — api/owned-games.js passes name/link only).
  // `vr` is true only when Steam's own store data confirms VR support;
  // null means VR status is unknown (store data unavailable).
  if (input.vr === true || input.vr === false || input.vr === null) out.vr = input.vr;
  if (input.source === "steam" || input.source === "manual") out.source = input.source;
  return out;
}
function normaliseOwnedGames(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [voter, games] of Object.entries(raw)) {
    const v = cleanVoterName(voter);
    if (v === null || !Array.isArray(games)) continue;
    const seen = new Set();
    const list = [];
    for (const g of games) {
      const cleaned = cleanOwnedGame(g);
      if (!cleaned) continue;
      // The owned-games list is VR-only (Ben, 29 Nov 2026). An entry
      // already confirmed non-VR by Steam's store data (vr === false)
      // is dropped here, so old non-VR imports stop showing at all —
      // no cap, no legacy pollution. vr === null (unknown) is kept:
      // the Steam import re-checks those and drops them only once
      // their VR status is actually resolved.
      if (cleaned.vr === false) continue;
      const key = cleaned.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        ...cleaned,
        deviceId: typeof g.deviceId === "string" ? g.deviceId : "",
        addedAt: typeof g.addedAt === "string" ? g.addedAt : "",
      });
    }
    if (list.length) out[v] = list;
  }
  return out;
}
// Public view of owned games: deviceIds stripped, each entry flagged
// `mine` when it was added by this device (so the UI only offers
// Remove on the voter's own entries; an admin sees them all as
// removable via the manage token instead).
function publicOwnedGames(ownedGames, deviceId) {
  const out = {};
  for (const [voter, games] of Object.entries(ownedGames || {})) {
    out[voter] = (games || []).map((g) => {
      // `links` is the multi-link form (Ben, 29 Nov 2026); older
      // entries only carry the single legacy `link`, so derive one.
      const links = Array.isArray(g.links) && g.links.length
        ? g.links.filter((l) => l && typeof l.url === "string").map((l) => ({ url: l.url, label: l.label || storeLabelForUrl(l.url) }))
        : (g.link ? [{ url: g.link, label: storeLabelForUrl(g.link) }] : []);
      return {
        name: g.name,
        link: links.length ? links[0].url : (g.link || ""),
        label: links.length ? links[0].label : "",
        links,
        vr: g.vr === true ? true : g.vr === false ? false : null,
        source: g.source === "steam" ? "steam" : "manual",
        mine: !!deviceId && !!g.deviceId && g.deviceId === deviceId,
      };
    });
  }
  return out;
}

/* ---------- Steam account links ----------
   steamLinks: { "<voter name>": { steamid64, personaName, source,
   deviceId, linkedAt } }. One link per voter: the Steam account they
   linked (via Steam OpenID sign-in, or by entering a SteamID / vanity
   URL) so their library can be imported into their owned-games list.
   The site-wide Steam Web API key (STEAM_API_KEY, a Vercel env var)
   is what talks to Steam — it is never stored here or in the repo.
   A link only works while the voter's Steam profile (Game details) is
   public; a private profile returns no games from Steam's API.
   deviceId is server-side only (it decides who may unlink / re-import)
   and is never sent to clients. Links survive weekly rollovers like
   voterNames and ownedGames. Meta has no public API for reading a
   Quest library, so there is no Meta link — that is stated on the
   games page rather than faked. */
const STEAMID64_RE = /^7656\d{13}$/;
function cleanSteamLink(input) {
  if (!input || typeof input !== "object") return null;
  if (typeof input.steamid64 !== "string" || !STEAMID64_RE.test(input.steamid64.trim())) return null;
  if (typeof input.personaName !== "string" || !input.personaName.trim() || input.personaName.length > 80) return null;
  return {
    steamid64: input.steamid64.trim(),
    personaName: input.personaName.trim(),
    source: input.source === "manual" ? "manual" : "openid",
    deviceId: typeof input.deviceId === "string" ? input.deviceId : "",
    linkedAt: typeof input.linkedAt === "string" ? input.linkedAt : "",
  };
}
function normaliseSteamLinks(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [voter, link] of Object.entries(raw)) {
    const v = cleanVoterName(voter);
    if (v === null) continue;
    const cleaned = cleanSteamLink(link);
    if (!cleaned) continue;
    out[v] = cleaned;
  }
  return out;
}
// Public view of Steam links: deviceIds stripped, so a client can show
// who is linked (and their Steam persona name) but never learn which
// device linked them.
function publicSteamLinks(steamLinks) {
  const out = {};
  for (const [voter, link] of Object.entries(steamLinks || {})) {
    if (!link || typeof link.steamid64 !== "string") continue;
    out[voter] = {
      steamid64: link.steamid64,
      personaName: link.personaName || "",
      source: link.source === "manual" ? "manual" : "openid",
      linkedAt: link.linkedAt || "",
    };
  }
  return out;
}

/* ---------- State shape ---------- */
function statePath(weekKey) {
  return `state-${weekKey}.json`;
}
function cloneGames(list) {
  const out = (list || []).map((g) => {
    // The "Other" option's wording is system-owned: the rename also
    // replaces its old blurb ("drop it in the group chat") with the
    // new one ("type your suggestion below"), so a stored week / draft
    // from before the rename shows the behaviour that actually exists.
    if (isOtherLine(g.line || "")) {
      return { line: OTHER_GAME.line, tag: OTHER_GAME.tag, blurb: OTHER_GAME.blurb, links: [], platforms: [] };
    }
    const out = {
      line: g.line || "",
      tag: g.tag || "",
      blurb: g.blurb || "",
      links: (g.links || []).map((l) => ({ label: l.label || "", url: l.url || "" })),
      platforms: cleanPlatforms(g.platforms),
    };
    // Dreamport variant option (27 Dec 2026): a poll entry added as
    // the Dreamport way to play, separate from the normal entry for
    // the same game. Its line differs ("X via Dreamport 🌌") because
    // votes are keyed by line; variant + dreamportId say what it is
    // even if the admin renames the line in Manage.
    if (g.variant === "dreamport") {
      out.variant = "dreamport";
      if (typeof g.dreamportId === "string" && DREAMPORT_ID_RE.test(g.dreamportId.trim())) {
        out.dreamportId = g.dreamportId.trim();
      }
    }
    return out;
  });
  // "Other" is always pinned last (Ben, 29 Nov 2026): it is a
  // built-in poll option, never a game, so no draft order or edit
  // can ever put it above a real game. Stable: the other games keep
  // their relative order.
  return pinOtherLast(out);
}
// Stable partition: every "Other" entry to the end, everything else
// in its original order. Used by cloneGames / cleanGames so the
// stored order itself is canonical, not just the rendering.
function pinOtherLast(games) {
  const list = Array.isArray(games) ? games.slice() : [];
  const rest = list.filter((g) => !isOtherLine((g && g.line) || ""));
  const other = list.filter((g) => isOtherLine((g && g.line) || ""));
  return rest.concat(other);
}
function defaultState(weekKey, seedGames) {
  return {
    week: weekKey,
    games: cloneGames(seedGames || DEFAULT_GAMES),
    votes: {}, // deviceId -> { games: [lines], attendance, updatedAt }
    requests: [], // { id, name, link, why, by, status, createdAt }
    languageRequests: [], // { language, note, contact, createdAt } — 'Request a language' (also emailed)
    // Per-voter email notification subscriptions (Ben, 13 Dec 2026).
    // Private: never returned in public state/results. Carried across
    // weeks so "next week's vote opens" can fire after the rollover.
    emailSubscriptions: [],
    // Which subscription is the admin's own (set from Manage), so
    // Manage and the vote form edit one shared record, keyed by email.
    adminNotificationEmail: "",
    emailSendLog: [], // hashed-IP timestamps, confirmation rate limiting only
    nextWeek: { games: null }, // draft for next week; null = same as this week
    passcode: null, // { salt, hash, algo } — never a plain-text passcode
    manageSecret: null, // random hex, signs manage unlock tokens; never sent to clients
    passcodeAttempts: null, // { failed, lockedUntil } — verify rate limiting; null = no failures recorded
    dreamportAdmin: null, // { accountIdHash, name, linkedAt } — the one Dreamport account linked to unlock Manage (Ben only); hash only, never the raw id
    // Permissions (defaults: manage admin-only, everything else open).
    // results/vote: "everyone" | "admin"; manage: "admin-only" | "open";
    // requests: "allowed" | "disabled". Survive weekly rollover.
    permissions: { results: "everyone", vote: "everyone", manage: "admin-only", requests: "allowed" },
    // Email notification recipients (admin-only, set in Manage).
    // Emails go out when a game is requested and as a Saturday reminder.
    // Default recipient is Ben's own address; the admin can change the
    // list in Manage, and a saved list is never overwritten.
    // `enabled` is the master on/off; `toggles` gates each email kind
    // separately (master off suppresses all). Defaults all ON, matching
    // the pre-toggle behaviour (game request + Saturday reminder sent).
    notifications: { emails: [...DEFAULT_NOTIFICATION_EMAILS], enabled: true, toggles: { ...DEFAULT_NOTIFICATION_TOGGLES } },
    // Required voters (admin-editable in Manage, separate from the
    // voter-name dropdown list). "All votes made" fires once per week
    // when every name on this list has voted. Anonymous votes never
    // count. `allVotesNotified` is per-week state (a new week is a new
    // blob, so it resets automatically).
    requiredVoters: [...DEFAULT_REQUIRED_VOTERS],
    allVotesNotified: false,
    // Optional voter names for the vote page dropdown (admin-editable in
    // Manage). Voting stays anonymous by default — a name is only stored
    // when the voter chooses one. A first-time custom name is added
    // here automatically when its owner votes (see api/vote.js).
    voterNames: [...DEFAULT_VOTER_NAMES],
    // Per-voter owned games: { "<voter name>": [{ name, link,
    // deviceId, addedAt }] }. Carried across weeks like voterNames.
    ownedGames: {},
    // Per-voter Steam account links (see the Steam links section
    // above). Carried across weeks like voterNames.
    steamLinks: {},
    // Ben & NeonOtter picks order (see the section above): the
    // hand-picked sort order, shared for everyone, survives the
    // weekly rollover. A bump only ever reorders this list.
    benPicksOrder: [...DEFAULT_BEN_PICKS_ORDER],
    // Whether the built-in "Other" poll option appears at all (Ben,
    // 29 Nov 2026). Other always stays in the stored games list,
    // pinned last — this flag only gates whether it is shown. An
    // admin toggles it in Manage; it survives the rollover.
    otherEnabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
function normaliseState(raw, weekKey) {
  const s = raw && typeof raw === "object" ? raw : {};
  // Votes keep the name the voter chose ("" = anonymous). Old votes
  // without a name stay anonymous.
  const votes = {};
  if (s.votes && typeof s.votes === "object") {
    for (const [deviceId, v] of Object.entries(s.votes)) {
      if (!v || typeof v !== "object") continue;
      // Old votes carry the pre-rename "Other (comment below)" line;
      // normaliseOtherLine() rewrites it so they still count under
      // "Other". A suggestion only survives when Other is actually
      // picked — un-picking Other drops it with the vote.
      const games = Array.isArray(v.games)
        ? v.games.filter((g) => typeof g === "string").map((g) => normaliseOtherLine(g))
        : [];
      const otherSuggestion = games.includes(OTHER_GAME.line) ? cleanOtherSuggestion(v.otherSuggestion) : "";
      votes[deviceId] = {
        games,
        attendance: typeof v.attendance === "string" ? v.attendance : "",
        name: cleanVoterName(v.name) || "",
        otherSuggestion,
        // Dreamport picks are separate options: they survive
        // whether or not the matching normal line is picked.
        dreamport: cleanDreamportPicks(v.dreamport),
        // Anonymous voter ID hash (Ben, 5 Dec 2026): only the hash is
        // ever stored — the raw code is never in the blob, so a
        // leaked state file cannot be used to take over a vote.
        anonHash: cleanAnonHash(v.anonHash),
        updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : "",
      };
    }
  }
  const storedLines = Array.isArray(s.games) ? s.games.map((g) => normaliseOtherLine((g && g.line) || "")) : [];
  const storedNames = Array.isArray(s.voterNames) ? cleanVoterNames(s.voterNames) : null;
  const recoveredLines = DEFAULT_GAMES.map((g) => normaliseOtherLine(g.line));
  const freshFallback = !s.passcode
    && ((storedLines.length === OLD_FRESH_GAME_LINES.length
      && storedLines.every((l, i) => l === OLD_FRESH_GAME_LINES[i]))
      || (storedLines.length === recoveredLines.length
        && storedLines.every((l, i) => l === recoveredLines[i])))
    && storedNames && storedNames.length === DEFAULT_VOTER_NAMES.length
    && storedNames.every((n, i) => n === DEFAULT_VOTER_NAMES[i]);
  const recoveryTombstones = unionTombstones(s.recoveryTombstones);
  return {
    // Only present once something has been deleted (see RECOVERY.md).
    ...(recoveryTombstones.length ? { recoveryTombstones } : {}),
    week: weekKey,
    games: freshFallback ? cloneGames(DEFAULT_GAMES)
      : Array.isArray(s.games) && s.games.length ? cloneGames(s.games) : cloneGames(DEFAULT_GAMES),
    votes,
    requests: Array.isArray(s.requests) ? s.requests.map(normaliseRequest).filter(Boolean) : [],
    nextWeek:
      s.nextWeek && typeof s.nextWeek === "object"
        ? { games: s.nextWeek.games ? cloneGames(s.nextWeek.games) : null }
        : { games: null },
    passcode: s.passcode || null,
    manageSecret: typeof s.manageSecret === "string" ? s.manageSecret : null,
    dreamportAdmin: cleanDreamportAdmin(s.dreamportAdmin),
    passcodeAttempts:
      s.passcodeAttempts && typeof s.passcodeAttempts === "object"
        ? {
            failed: typeof s.passcodeAttempts.failed === "number" ? s.passcodeAttempts.failed : 0,
            lockedUntil: typeof s.passcodeAttempts.lockedUntil === "string" ? s.passcodeAttempts.lockedUntil : null,
          }
        : null,
    permissions: normalisePermissions(s.permissions, s.manageMode),
    notifications: normaliseNotificationSettings(
      s.notifications && typeof s.notifications === "object" ? s.notifications : null
    ),
    requiredVoters: filterRequiredVotersToVoterNames(
      migrateRequiredVoters(s.requiredVoters),
      Array.isArray(s.voterNames) ? cleanVoterNames(s.voterNames) || [...DEFAULT_VOTER_NAMES] : [...DEFAULT_VOTER_NAMES]
    ),
    allVotesNotified: s.allVotesNotified === true,
    voterNames: freshFallback ? [...RECOVERED_VOTER_NAMES]
      : Array.isArray(s.voterNames)
        ? cleanVoterNames(s.voterNames) || [...DEFAULT_VOTER_NAMES]
        : [...DEFAULT_VOTER_NAMES],
    ownedGames: normaliseOwnedGames(s.ownedGames),
    steamLinks: normaliseSteamLinks(s.steamLinks),
    benPicksOrder: cleanBenPicksOrder(s.benPicksOrder),
    otherEnabled: s.otherEnabled === false ? false : true,
    languageRequests: Array.isArray(s.languageRequests)
      ? s.languageRequests.slice(0, 50).map((r) => ({
          type: r && r.type === "feedback" ? "feedback" : "request",
          language: String((r && r.language) || "").slice(0, 60),
          note: String((r && r.note) || "").slice(0, 1000),
          contact: String((r && r.contact) || "").slice(0, 120),
          page: String((r && r.page) || "").slice(0, 120),
          createdAt: String((r && r.createdAt) || ""),
        })).filter((r) => r.language)
      : [],
    emailSubscriptions: cleanEmailSubscriptions(s.emailSubscriptions),
    adminNotificationEmail: isValidEmail(s.adminNotificationEmail || "") ? String(s.adminNotificationEmail).trim().toLowerCase() : "",
    emailSendLog: cleanEmailSendLog(s.emailSendLog),
    createdAt: s.createdAt || new Date().toISOString(),
    updatedAt: s.updatedAt || new Date().toISOString(),
  };
}

/* The Blob API sometimes returns a weak ETag (W/"...") and sometimes a
   quoted strong ETag ("..."). `put` with `ifMatch` only accepts the bare
   hash — a weak or quoted value fails with "ETag mismatch" on every
   write after the first one. Normalise here so every write uses the
   bare hash. (Verified locally: put with the bare hash succeeds for
   both strong and weak source ETags.) */
function normaliseEtag(etag) {
  if (!etag || typeof etag !== "string") return null;
  return etag.replace(/^W\//, "").replace(/^"|"$/g, "") || null;
}

async function readBlob(pathname) {
  const res = await get(pathname, { access: "private", useCache: false });
  if (!res) return { data: null, etag: null };
  const text = await new Response(res.stream).text();
  return { data: JSON.parse(text), etag: normaliseEtag(res.blob.etag) };
}

/* Read this week's state, seeding it from last week's games when this is
   a new week. The draft rule (Ben's default): next week's games are the
   SAME as this week's, carried over unchanged — including the "Other"
   option. Two exceptions, both set by the admin in Manage:
   - the explicit next-week draft (approved requests land there, and
     "Change the games" replaces it) wins over the carry-over;
   - anything the admin removed from this week's games stays removed,
     unless it is the "Other" option, which the carry-over always keeps.
   Returns { state, etag } (etag null if not yet stored). */
async function readState(weekKey) {
  const path = statePath(weekKey);
  const { data, etag } = await readBlob(path);
  if (data) return { state: normaliseState(data, weekKey), etag };
  // New week: seed from the previous week's next-week draft, if there is one.
  let seedGames = null;
  let carry = null; // manage mode + admin passcode carry over so a new week never resets who can manage
  try {
    const { blobs } = await list({ prefix: "state-", limit: 100 });
    const weeks = blobs
      .map((b) => b.pathname.replace(/^state-/, "").replace(/\.json$/, ""))
      .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w) && w < weekKey)
      .sort();
    const prev = weeks[weeks.length - 1];
    if (prev) {
      const prevState = await readBlob(statePath(prev));
      if (prevState.data) {
        const norm = normaliseState(prevState.data, prev);
        // An explicit draft wins: it already contains any requests Ben
        // approved last week, plus any edits he made to next week's games.
        // Otherwise the new week starts with last week's games, carried
        // over unchanged (minus anything he removed, Other excepted).
        if (norm.nextWeek.games) seedGames = norm.nextWeek.games;
        else seedGames = ensureOtherOption(norm.games);
        carry = {
          permissions: norm.permissions,
          notifications: norm.notifications,
          voterNames: norm.voterNames,
          requiredVoters: norm.requiredVoters,
          ownedGames: norm.ownedGames,
          steamLinks: norm.steamLinks,
          benPicksOrder: norm.benPicksOrder,
          otherEnabled: norm.otherEnabled,
          passcode: norm.passcode,
          manageSecret: norm.manageSecret,
          passcodeAttempts: norm.passcodeAttempts,
          dreamportAdmin: norm.dreamportAdmin,
          languageRequests: norm.languageRequests,
          emailSubscriptions: norm.emailSubscriptions,
          adminNotificationEmail: norm.adminNotificationEmail,
          emailSendLog: norm.emailSendLog,
          recoveryTombstones: norm.recoveryTombstones,
        };
      }
    }
  } catch (e) {
    // Listing failure must not block seeding; defaults are the fallback.
  }
  const state = defaultState(weekKey, seedGames);
  if (carry) {
    // Admin-only manage is only usable if the passcode (and its signing
    // secret) survive too — otherwise nobody could ever unlock it.
    // A verify lockout also carries over, so it can't be dodged by
    // waiting for Sunday.
    state.permissions = carry.permissions;
    state.notifications = carry.notifications;
    state.voterNames = carry.voterNames;
    state.requiredVoters = carry.requiredVoters;
    state.ownedGames = carry.ownedGames;
    state.steamLinks = carry.steamLinks;
    state.benPicksOrder = carry.benPicksOrder;
    state.otherEnabled = carry.otherEnabled;
    state.passcode = carry.passcode;
    state.manageSecret = carry.manageSecret;
    state.passcodeAttempts = carry.passcodeAttempts;
    state.dreamportAdmin = carry.dreamportAdmin;
    state.languageRequests = carry.languageRequests || [];
    state.emailSubscriptions = carry.emailSubscriptions || [];
    state.adminNotificationEmail = carry.adminNotificationEmail || "";
    state.emailSendLog = carry.emailSendLog || [];
    if (carry.recoveryTombstones) state.recoveryTombstones = carry.recoveryTombstones;
  }
  return { state, etag: null };
}

/* Optimistic-concurrency write: mutate a fresh copy, write with ifMatch,
   retry from a fresh read when someone else wrote first. */
async function updateState(weekKey, mutate) {
  let lastError = null;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const { state, etag } = await readState(weekKey);
    const next = JSON.parse(JSON.stringify(state));
    mutate(next);
    next.updatedAt = new Date().toISOString();
    const body = JSON.stringify(next);
    try {
      if (etag) {
        await put(statePath(weekKey), body, {
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: true,
          ifMatch: etag,
          contentType: "application/json",
        });
      } else {
        try {
          await put(statePath(weekKey), body, {
            access: "private",
            addRandomSuffix: false,
            allowOverwrite: false,
            contentType: "application/json",
          });
        } catch (e) {
          if (e && /already exists/i.test(e.message || "")) throw Object.assign(e, { conflict: true });
          throw e;
        }
      }
      return next;
    } catch (e) {
      lastError = e;
      const conflict =
        e && (e.conflict || e.name === "BlobPreconditionFailedError" || /precondition|already exists|409/i.test(e.message || ""));
      if (!conflict || attempt === MAX_RETRIES - 1) throw e;
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
    }
  }
  throw lastError || new Error("updateState failed");
}

/* Keep an already-created next-week blob in step with the draft:
   when the admin approves a request or edits next week's games, the
   games in next week's blob (if early votes have already created it)
   are replaced with the new draft, so early voters vote on the same
   list the main poll will show after the reset. Votes already cast
   are kept as stored. If no next-week blob exists yet this creates
   one — identical to what the rollover seeding would create, just
   earlier — so it is safe to call unconditionally. Never throws: a
   sync failure must not fail the manage action that triggered it. */
async function syncDraftToNextWeek(weekKey, draftGames) {
  try {
    const nk = nextWeekKey();
    // Only sync the draft of the current week forward — a draft for
    // some other week is not this week's business.
    if (weekKey !== nextSundayKey()) return;
    await updateState(nk, (s) => {
      s.games = cloneGames(draftGames);
    });
  } catch (e) {
    console.error("syncDraftToNextWeek failed", e);
  }
}

/* Same pattern as syncDraftToNextWeek, for the two site-wide settings
   that must survive into an already-created next-week blob (early
   voting seeds it before the rollover): a bump to the Ben &
   NeonOtter picks order, and the Other enable/disable toggle. Never
   throws: a sync failure must not fail the manage action. */
async function syncBenPicksOrderToNextWeek(weekKey, order) {
  try {
    if (weekKey !== nextSundayKey()) return;
    await updateState(nextWeekKey(), (s) => {
      s.benPicksOrder = cleanBenPicksOrder(order);
    });
  } catch (e) {
    console.error("syncBenPicksOrderToNextWeek failed", e);
  }
}
async function syncOtherEnabledToNextWeek(weekKey, enabled) {
  try {
    if (weekKey !== nextSundayKey()) return;
    await updateState(nextWeekKey(), (s) => {
      s.otherEnabled = enabled === false ? false : true;
    });
  } catch (e) {
    console.error("syncOtherEnabledToNextWeek failed", e);
  }
}

/* Dreamport admin link (Ben, 27 Dec 2026): one Dreamport account
   can be linked to unlock Manage instead of typing the passcode.
   Linking itself needs the passcode (or an already-unlocked admin
   token) once, so nobody else's Dreamport account can take it.
   Only a hash of Dreamport's stable account id is stored. */
function cleanDreamportAdmin(raw) {
  if (!raw || typeof raw !== "object") return null;
  const hash = typeof raw.accountIdHash === "string" ? raw.accountIdHash.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  return {
    accountIdHash: hash,
    name: cleanVoterName(raw.name) || "",
    linkedAt: typeof raw.linkedAt === "string" ? raw.linkedAt.slice(0, 40) : "",
  };
}
function dreamportAccountIdHash(accountId) {
  if (typeof accountId !== "string" || !/^[0-9a-f]{64}$/i.test(accountId.trim())) return null;
  return crypto.createHash("sha256").update("dreamport-admin:" + accountId.trim().toLowerCase()).digest("hex");
}
function isDreamportAdmin(state, accountId) {
  const link = cleanDreamportAdmin(state && state.dreamportAdmin);
  const hash = dreamportAccountIdHash(accountId);
  if (!link || !hash) return false;
  const a = Buffer.from(link.accountIdHash, "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/* Short-lived signed ticket carrying a just-proved Dreamport
   identity from dreamport-unlock (not linked yet) to
   dreamport-link, where the passcode is entered once. Signed
   with the manage secret, 10 minutes, identity hash + name only. */
function issueDreamportLinkTicket(secret, accountId, name) {
  const hash = dreamportAccountIdHash(accountId);
  if (!secret || !hash) return null;
  const expiry = Date.now() + 10 * 60 * 1000;
  const payload = expiry + "." + hash + "." + Buffer.from(String(name || "").slice(0, 80), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update("dreamport-link:" + payload).digest("hex");
  return Buffer.from(payload + "." + sig).toString("base64url");
}
function verifyDreamportLinkTicket(ticket, secret) {
  if (!ticket || !secret || typeof ticket !== "string" || !/^[A-Za-z0-9_-]+$/.test(ticket)) return null;
  try {
    const decoded = Buffer.from(ticket, "base64url").toString("utf8");
    if (Buffer.from(decoded, "utf8").toString("base64url") !== ticket) return null;
    const parts = decoded.split(".");
    if (parts.length !== 4) return null;
    const [expiryStr, hash, nameB64, sig] = parts;
    const expiry = Number(expiryStr);
    if (!expiry || expiry < Date.now() || !/^[0-9a-f]{64}$/.test(hash)) return null;
    const payload = expiryStr + "." + hash + "." + nameB64;
    const expected = crypto.createHmac("sha256", secret).update("dreamport-link:" + payload).digest("hex");
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return { accountIdHash: hash, name: cleanVoterName(Buffer.from(nameB64, "base64url").toString("utf8")) || "" };
  } catch (e) { return null; }
}
async function syncDreamportAdminToNextWeek(weekKey, link) {
  try {
    if (weekKey !== nextSundayKey()) return;
    await updateState(nextWeekKey(), (s) => { s.dreamportAdmin = cleanDreamportAdmin(link); });
  } catch (e) { console.error("syncDreamportAdminToNextWeek failed", e); }
}

async function listWeeks() {
  const { blobs } = await list({ prefix: "state-", limit: 100 });
  // History is past weeks only: a week whose Sunday is in the future
  // must never appear here, however its blob got created — early
  // voting seeds next week's blob (2026-12-06) before that week has
  // begun, and it showed up as a "past week" with 1 voter (Ben,
  // 29 Nov 2026). The current week is included (Manage hides it
  // client-side); anything after it is not.
  const current = nextSundayKey();
  const weeks = blobs
    .map((b) => b.pathname.replace(/^state-/, "").replace(/\.json$/, ""))
    .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w) && w <= current)
    .sort()
    .reverse();
  const out = [];
  for (const w of weeks) {
    const { data } = await readBlob(statePath(w));
    if (!data) continue;
    const s = normaliseState(data, w);
    out.push({ week: w, dateStr: sundayDateStr(w), results: computeResults(s) });
  }
  return out;
}

/* ---------- Results ----------
   Each game row carries the names of the voters who picked it (`names`)
   and how many of them were anonymous (`anonymous`). Only names the
   voter chose are ever listed — anonymous votes are just counted.
   Attendance rows get the same treatment (attendanceNames /
   attendanceAnonymous). */
function computeResults(state) {
  const voters = Object.keys(state.votes || {}).length;
  const gameCounts = {};
  const gameNames = {};
  const gameAnon = {};
  // Dreamport options are separate from the normal game rows
  // (Ben, 27 Dec 2026): one row per Dreamport game picked, keyed
  // by catalogue id, with its own count and names. A voter who
  // ticked both the normal game and its Dreamport option counts
  // in both rows; a Dreamport-only voter counts only here.
  // Anonymous picks count in the number, never in the names.
  const dreamportRows = {};
  state.games.forEach((g) => {
    gameCounts[g.line] = 0;
    gameNames[g.line] = [];
    gameAnon[g.line] = 0;
  });
  const att = { "Yes ✅": 0, "Maybe 🤷": 0, "No ❌": 0 };
  const attNames = { "Yes ✅": [], "Maybe 🤷": [], "No ❌": [] };
  const attAnon = { "Yes ✅": 0, "Maybe 🤷": 0, "No ❌": 0 };
  // "Other" suggestions, in vote order: { suggestion, name, anonymous }.
  // The suggester's name shows only when they chose one; anonymous
  // suggestions are just counted as anonymous, like anonymous votes.
  const otherSuggestions = [];
  for (const v of Object.values(state.votes || {})) {
    const name = typeof v.name === "string" ? v.name.trim() : "";
    const suggestion = cleanOtherSuggestion(v.otherSuggestion);
    // Belt and braces: a vote read straight from a blob (not through
    // normaliseState) may still carry the pre-rename Other line.
    const vGames = (v.games || []).map((l) => normaliseOtherLine(l));
    if (suggestion && vGames.some((l) => isOtherLine(l))) {
      otherSuggestions.push({ suggestion, name, anonymous: !name });
    }
    cleanDreamportPicks(v.dreamport).forEach((pick) => {
      const row = dreamportRows[pick.id] ||
        (dreamportRows[pick.id] = { id: pick.id, name: pick.name, line: pick.line || "", count: 0, names: [], anonymous: 0 });
      row.count += 1;
      if (name) row.names.push(name);
      else row.anonymous += 1;
    });
    vGames.forEach((line) => {
      if (line in gameCounts) {
        gameCounts[line] += 1;
        if (name) gameNames[line].push(name);
        else gameAnon[line] += 1;
      } else {
        gameCounts[line] = 1;
        gameNames[line] = name ? [name] : [];
        gameAnon[line] = name ? 0 : 1;
      }
    });
    if (v.attendance in att) {
      att[v.attendance] += 1;
      if (name) attNames[v.attendance].push(name);
      else attAnon[v.attendance] += 1;
    }
  }
  return {
    voters,
    games: state.games.map((g) => ({
      line: g.line,
      count: gameCounts[g.line] || 0,
      names: gameNames[g.line] || [],
      anonymous: gameAnon[g.line] || 0,
      // Suggestions live on the "Other" row itself, so the vote page
      // and Manage past-weeks view show them under the option.
      suggestions: isOtherLine(g.line) ? otherSuggestions : [],
    })),
    otherSuggestions,
    // Separate Dreamport options, most picked first.
    dreamport: Object.values(dreamportRows).sort((a, b) =>
      b.count - a.count || a.name.localeCompare(b.name)),
    attendance: att,
    attendanceNames: attNames,
    attendanceAnonymous: attAnon,
    summary: `${att["Yes ✅"]} in, ${att["Maybe 🤷"]} maybe, ${att["No ❌"]} out`,
  };
}

/* ---------- Validation ---------- */
function isHttpUrl(u) {
  if (typeof u !== "string" || !u) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch (e) {
    return false;
  }
}

/* ---------- Store links & cross-platform ----------
   A game can carry several store links (Steam, Meta Quest, PlayStation,
   ...). Only real, verified links are ever stored — never guessed. A game
   is cross-platform only when its links cover 2+ distinct known stores;
   a single store never earns the claim, and "other" links don't count. */
function storeKeyForUrl(u) {
  try {
    const h = new URL(u).hostname.toLowerCase();
    if (h.includes("steampowered.com")) return "steam";
    if (h === "meta.com" || h.endsWith(".meta.com")) return "meta";
    if (h.includes("playstation.com")) return "playstation";
    return "other";
  } catch (e) {
    return "other";
  }
}
function storeLabelForKey(key) {
  if (key === "steam") return "Steam";
  if (key === "meta") return "Meta Quest";
  if (key === "playstation") return "PlayStation";
  return "Store";
}
function storeLabelForUrl(u) {
  return storeLabelForKey(storeKeyForUrl(u));
}
// Distinct known stores covered by a links array (ignores "other").
function distinctStoreKeys(links) {
  const keys = new Set();
  for (const l of links || []) {
    const k = storeKeyForUrl(l.url);
    if (k !== "other") keys.add(k);
  }
  return [...keys];
}
function isCrossPlatform(links) {
  return distinctStoreKeys(links).length >= 2;
}

/* ---------- Platform flags (no link required) ----------
   A game can be flagged as being on a platform (Steam, Meta Quest,
   PlayStation) without any store URL — Ben, 29 Nov 2026: approved
   requests often only carry a Steam link, but the game is also on
   Meta Quest, and he shouldn't have to find and paste the link just
   to say so. `platforms` is a list of store keys, distinct from
   `links` (real URLs). A flag never invents a URL: a flagged platform
   with no link is shown as a plain badge, never as a clickable store
   link. Cross-platform status counts the union of linked stores and
   flags. */
const PLATFORM_KEYS = ["steam", "meta", "playstation"];
function cleanPlatforms(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const p of input) {
    if (typeof p !== "string") continue;
    const k = p.trim().toLowerCase();
    if (PLATFORM_KEYS.includes(k) && !out.includes(k)) out.push(k);
  }
  return out;
}
// All distinct known stores a game is on: linked stores + flags,
// in canonical order.
function platformKeysForGame(game) {
  const keys = new Set(distinctStoreKeys((game && game.links) || []));
  for (const k of cleanPlatforms(game && game.platforms)) keys.add(k);
  return PLATFORM_KEYS.filter((k) => keys.has(k));
}
function platformNamesForGame(game) {
  return platformKeysForGame(game).map((k) => storeLabelForKey(k));
}
// Flagged platforms that have NO link — shown as plain badges, never
// as links.
function unlinkedPlatformKeysForGame(game) {
  const linked = new Set(distinctStoreKeys((game && game.links) || []));
  return cleanPlatforms(game && game.platforms).filter((k) => !linked.has(k));
}
function isCrossPlatformGame(game) {
  return platformKeysForGame(game).length >= 2;
}
// Clean a links array: keep only valid http(s) URLs, de-duplicated,
// labelled by store. Falls back to a single legacy URL when no links.
function normaliseLinks(links, fallbackUrl) {
  const out = [];
  const seen = new Set();
  for (const l of links || []) {
    if (!l || typeof l.url !== "string" || !isHttpUrl(l.url) || l.url.length > 500) continue;
    const url = l.url.trim();
    if (seen.has(url)) continue;
    seen.add(url);
    const label = typeof l.label === "string" && l.label.trim() ? l.label.trim().slice(0, 40) : storeLabelForUrl(url);
    out.push({ label, url });
  }
  if (!out.length && typeof fallbackUrl === "string" && isHttpUrl(fallbackUrl) && fallbackUrl.length <= 500) {
    out.push({ label: storeLabelForUrl(fallbackUrl), url: fallbackUrl.trim() });
  }
  return out;
}
// Who may cancel a game request (Ben, 27 Dec 2026): the browser that
// made it, identified by device id exactly like owned games, but only
// a SHA-256 hash of the device id is stored on the request and it is
// never sent to the public pages (they get a `mine` flag instead).
// Requests made before this have no owner hash: those can be cancelled
// when the device's remembered name matches the requester name, the
// same name-based trust named votes already use on this site.
function requestOwnerHash(deviceId) {
  const id = cleanDeviceId(deviceId);
  return id ? crypto.createHash("sha256").update("request-owner:" + id).digest("hex") : "";
}
function publicRequest(r, deviceId, name) {
  const n = normaliseRequest(r);
  if (!n) return null;
  const mine = (!!n.ownerHash && n.ownerHash === requestOwnerHash(deviceId)) ||
    (!n.ownerHash && !!n.by && typeof name === "string" &&
      n.by.trim().toLowerCase() === name.trim().toLowerCase() && !!name.trim());
  delete n.ownerHash;
  return { ...n, mine };
}
// Clean a stored game request, guaranteeing a links array (derived from
// the legacy single `link` when the request predates links).
function normaliseRequest(r) {
  if (!r || typeof r !== "object") return null;
  const links = normaliseLinks(r.links, r.link);
  return {
    id: typeof r.id === "string" ? r.id : "",
    name: typeof r.name === "string" ? r.name : "",
    link: links.length ? links[0].url : typeof r.link === "string" ? r.link : "",
    links,
    // Platform flags (no link required — Ben, 29 Nov 2026): platforms
    // the game is on, set at request time or edited in Manage before
    // approval. A flag never invents a URL.
    platforms: cleanPlatforms(r.platforms),
    why: typeof r.why === "string" ? r.why : "",
    by: typeof r.by === "string" ? r.by : "",
    status: typeof r.status === "string" ? r.status : "pending",
    createdAt: typeof r.createdAt === "string" ? r.createdAt : "",
    editedAt: typeof r.editedAt === "string" ? r.editedAt : "",
    ownerHash: cleanAnonHash(r.ownerHash),
  };
}
function cleanGames(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 12) return null;
  const out = [];
  for (const g of input) {
    if (!g || typeof g.line !== "string" || !g.line.trim() || g.line.length > 120) return null;
    const links = [];
    for (const l of g.links || []) {
      if (!l.url) continue;
      if (typeof l.label !== "string" || l.label.length > 40 || !isHttpUrl(l.url) || l.url.length > 500) return null;
      links.push({ label: l.label.trim() || "Store", url: l.url.trim() });
    }
    const entry = {
      line: g.line.trim(),
      tag: typeof g.tag === "string" ? g.tag.slice(0, 80) : "",
      blurb: typeof g.blurb === "string" ? g.blurb.slice(0, 500) : "",
      links,
      platforms: cleanPlatforms(g.platforms),
    };
    if (g.variant === "dreamport") {
      entry.variant = "dreamport";
      if (typeof g.dreamportId === "string" && DREAMPORT_ID_RE.test(g.dreamportId.trim())) {
        entry.dreamportId = g.dreamportId.trim();
      }
    }
    out.push(entry);
  }
  // "Other" pinned last here too (Ben, 29 Nov 2026) — a Manage save
  // can never put it above a real game.
  return pinOtherLast(out);
}
function cleanRequest(input) {
  if (!input || typeof input.name !== "string" || !input.name.trim() || input.name.length > 120) return null;
  // Several store links may be supplied (Steam + Meta, ... — Ben,
  // 29 Nov 2026), as `links` or the legacy single `link`.
  const links = cleanOwnedLinks(input);
  if (links === null) return null;
  const link = links.length ? links[0].url : "";
  return {
    name: input.name.trim(),
    link,
    links,
    // Platform flags, if the requester ticked any (no link needed).
    platforms: cleanPlatforms(input.platforms),
    why: typeof input.why === "string" ? input.why.trim().slice(0, 500) : "",
    by: typeof input.by === "string" ? input.by.trim().slice(0, 80) : "",
  };
}
function cleanDeviceId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : null;
}

/* ---------- Notification email addresses ----------
   Admin-only list, stored in the shared state. Ben's own address is the
   default recipient (his request, 28 Nov 2026): seeded whenever no list
   is stored yet. An admin-saved list is never overwritten.
   cleanEmails returns a de-duplicated lower-cased array, or null when
   the input is not a valid list (bad address, too many, wrong type). */
const MAX_NOTIFICATION_EMAILS = 10;
const DEFAULT_NOTIFICATION_EMAILS = ["benjaminjob01@gmail.com"];
function isValidEmail(e) {
  return (
    typeof e === "string" &&
    e.trim().length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim())
  );
}
function cleanEmails(input) {
  if (!Array.isArray(input)) return null;
  if (input.length > MAX_NOTIFICATION_EMAILS) return null;
  const out = [];
  const seen = new Set();
  for (const e of input) {
    if (!isValidEmail(e)) return null;
    const v = e.trim().toLowerCase();
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

// Seed the default recipient when no list is stored yet (missing,
// invalid or empty — the live state currently stores an empty list).
// A non-empty saved list is returned unchanged, never overwritten.
function defaultedEmails(input) {
  const cleaned = cleanEmails(input);
  return cleaned && cleaned.length ? cleaned : [...DEFAULT_NOTIFICATION_EMAILS];
}

/* ---------- Email notification toggles ----------
   Six switches in Manage, server-enforced: master `enabled` plus one
   per email kind. Old states that predate toggles get all ON (the
   pre-toggle behaviour: game request + Saturday reminder sent). */
const NOTIFICATION_TOGGLE_KEYS = ["newVote", "voteChanged", "allVotes", "gameRequest", "saturdayReminder", "languageRequest", "translationFeedback"];
const DEFAULT_NOTIFICATION_TOGGLES = {
  newVote: true,
  voteChanged: true,
  allVotes: true,
  gameRequest: true,
  saturdayReminder: true,
  // Language requests / translation feedback (Ben, 13 Dec 2026):
  // default ON, matching the existing behaviour of emailing them.
  languageRequest: true,
  translationFeedback: true,
};
function normaliseNotificationSettings(raw) {
  const n = raw && typeof raw === "object" ? raw : {};
  const toggles = { ...DEFAULT_NOTIFICATION_TOGGLES };
  if (n.toggles && typeof n.toggles === "object") {
    for (const k of NOTIFICATION_TOGGLE_KEYS) {
      if (typeof n.toggles[k] === "boolean") toggles[k] = n.toggles[k];
    }
  }
  return {
    emails: defaultedEmails(n.emails),
    enabled: n.enabled === undefined ? true : n.enabled === true,
    toggles,
  };
}
// True when this kind of email may be sent: master on AND its toggle on.
function notificationEnabled(state, key) {
  const n = state && state.notifications;
  if (!n || n.enabled !== true) return false;
  return !!(n.toggles && n.toggles[key] === true);
}
// True when every name on the Required voters list has a vote in this
// week's state. Anonymous votes never count (they carry no name), and
// an empty required list never completes. Matching is case-insensitive
// on the trimmed name, so "andrew" counts for "Andrew".
function allVotesComplete(state) {
  const required = Array.isArray(state.requiredVoters) ? state.requiredVoters : [];
  if (!required.length) return false;
  const voted = new Set();
  for (const v of Object.values(state.votes || {})) {
    const name = typeof v.name === "string" ? v.name.trim().toLowerCase() : "";
    if (name) voted.add(name);
  }
  return required.every((n) => voted.has(String(n).trim().toLowerCase()));
}


/* ---------- Per-voter email notifications (Ben, 13 Dec 2026) ----------
   A voter may optionally leave an email address with their vote and
   choose what to be emailed about. Only the vote confirmation is on
   by default when an email is given; everything else is opt-in.
   Subscriptions live in the (private) week state, are carried across
   the weekly rollover, and are never exposed in public state or
   results. The admin can see them in Manage (Ben, 13 Dec 2026:
   who, address, preferences) via an admin-token-only endpoint.
   Deleting the vote removes the subscription.
   Identity follows the vote itself: name for a named vote, the
   anonymous-code hash for an anonymous vote, else the device id. */
const EMAIL_PREF_KEYS = ["confirm", "newVotes", "nextWeekOpen", "allRequired"];
function cleanEmailPrefs(input) {
  const p = input && typeof input === "object" ? input : {};
  return {
    // Confirmation defaults ON when an email is provided (Ben);
    // an explicit false is respected. The rest default OFF.
    confirm: p.confirm === undefined ? true : p.confirm === true,
    newVotes: p.newVotes === true,
    nextWeekOpen: p.nextWeekOpen === true,
    allRequired: p.allRequired === true,
  };
}
function emailIdentity(name, anonHash, deviceId) {
  const n = (name || "").trim().toLowerCase();
  if (n) return "name:" + n;
  const h = cleanAnonHash(anonHash);
  if (h) return "anon:" + h;
  return deviceId ? "device:" + deviceId : "";
}
function cleanEmailSubscriptions(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seenEmail = new Set();
  for (const r of input.slice(0, 100)) {
    if (!r || typeof r !== "object") continue;
    if (!isValidEmail(r.email || "")) continue;
    const email = String(r.email).trim().toLowerCase();
    if (seenEmail.has(email)) continue;
    seenEmail.add(email);
    out.push({
      id: typeof r.id === "string" && /^[a-f0-9]{12,32}$/.test(r.id) ? r.id : crypto.randomBytes(8).toString("hex"),
      identity: typeof r.identity === "string" ? r.identity.slice(0, 200) : "",
      email,
      prefs: cleanEmailPrefs(r.prefs),
      subscribedWeek: typeof r.subscribedWeek === "string" ? r.subscribedWeek : "",
      createdAt: typeof r.createdAt === "string" ? r.createdAt : "",
      updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
      lastOpenWeek: typeof r.lastOpenWeek === "string" ? r.lastOpenWeek : "",
      lastAllRequiredWeek: typeof r.lastAllRequiredWeek === "string" ? r.lastAllRequiredWeek : "",
      sentAt: Array.isArray(r.sentAt) ? r.sentAt.filter((t) => typeof t === "number").slice(-30) : [],
    });
  }
  return out;
}
function cleanEmailSendLog(input) {
  if (!Array.isArray(input)) return [];
  const cutoff = Date.now() - 3600 * 1000;
  return input
    .filter((r) => r && typeof r.ipHash === "string" && typeof r.at === "number" && r.at > cutoff)
    .slice(-200)
    .map((r) => ({ ipHash: r.ipHash.slice(0, 64), at: r.at }));
}
// Insert/replace a subscription. One per identity and one per email
// address, so the same person can never be emailed twice for one
// event. Notification markers from a replaced record are kept, so
// re-saving preferences cannot re-fire a once-per-week email.
function upsertEmailSubscription(list, sub) {
  const subs = cleanEmailSubscriptions(list);
  const old = subs.find((x) => x.identity === sub.identity || x.email === sub.email) || null;
  const rest = subs.filter((x) => x.identity !== sub.identity && x.email !== sub.email);
  const merged = {
    ...(old || {}),
    ...sub,
    prefs: cleanEmailPrefs(sub.prefs),
    id: old ? old.id : sub.id,
    createdAt: old && old.createdAt ? old.createdAt : sub.createdAt,
    subscribedWeek: old && old.subscribedWeek ? old.subscribedWeek : sub.subscribedWeek,
    lastOpenWeek: old ? old.lastOpenWeek : "",
    lastAllRequiredWeek: old ? old.lastAllRequiredWeek : "",
    sentAt: old ? old.sentAt : [],
  };
  rest.push(merged);
  return { subscriptions: rest, subscription: merged, previous: old };
}
/* Edit an email address (Ben, 13 Dec 2026): move a subscription to a
   new address, keeping its id, preferences and once-per-week markers,
   so editing never re-fires an email or loses the unsubscribe link.
   Returns conflict:true (and the untouched list) when the new address
   already belongs to a different subscription — addresses are never
   merged silently. */
function renameEmailSubscription(list, oldEmail, newEmail, prefs) {
  const subs = cleanEmailSubscriptions(list);
  const old = String(oldEmail || "").trim().toLowerCase();
  const next = String(newEmail || "").trim().toLowerCase();
  const target = subs.find((x) => x.email === old) || null;
  if (!target) return { subscriptions: subs, subscription: null, previous: null, conflict: false };
  if (next !== old && subs.some((x) => x.email === next)) {
    return { subscriptions: subs, subscription: null, previous: target, conflict: true };
  }
  const renamed = {
    ...target,
    email: next,
    prefs: prefs ? cleanEmailPrefs(prefs) : target.prefs,
    updatedAt: new Date().toISOString(),
  };
  return {
    subscriptions: subs.map((x) => (x.email === old ? renamed : x)),
    subscription: renamed,
    previous: target,
    conflict: false,
  };
}
/* Merge two subscriptions into one (Ben, 13 Dec 2026): admin-authenticated
   Manage edits only. Ben's admin address and his voter address were two
   records for the same person, and renaming one onto the other was refused
   as "already used by another voter" — himself. Merging keeps one record
   at the new address: preferences are the union, the vote identity wins
   over an admin: identity (so the vote form keeps editing the record),
   the destination id/unsubscribe link is kept, and once-per-week markers
   and send history carry over so nothing re-fires. The vote form still
   refuses address clashes — merging there would let one voter take over
   another's preferences. */
function mergeEmailSubscriptions(list, oldEmail, newEmail) {
  const subs = cleanEmailSubscriptions(list);
  const old = String(oldEmail || "").trim().toLowerCase();
  const next = String(newEmail || "").trim().toLowerCase();
  const source = subs.find((x) => x.email === old) || null;
  const dest = subs.find((x) => x.email === next) || null;
  if (!source || old === next) {
    return { subscriptions: subs, subscription: dest || source, merged: false };
  }
  if (!dest) {
    const renamed = renameEmailSubscription(subs, old, next, null);
    return { subscriptions: renamed.subscriptions, subscription: renamed.subscription, merged: false };
  }
  const prefs = {};
  for (const k of EMAIL_PREF_KEYS) prefs[k] = !!(source.prefs[k] || dest.prefs[k]);
  const isAdminIdentity = (id) => !id || id.startsWith("admin:");
  const identity = !isAdminIdentity(dest.identity) ? dest.identity
    : !isAdminIdentity(source.identity) ? source.identity
    : dest.identity || source.identity;
  const earliest = [source.createdAt, dest.createdAt].filter(Boolean).sort()[0] || "";
  const subscribedWeek = [source.subscribedWeek, dest.subscribedWeek].filter(Boolean).sort()[0] || "";
  const merged = {
    ...dest,
    identity,
    email: next,
    prefs,
    subscribedWeek,
    createdAt: earliest,
    updatedAt: new Date().toISOString(),
    lastOpenWeek: [source.lastOpenWeek, dest.lastOpenWeek].filter(Boolean).sort().pop() || "",
    lastAllRequiredWeek: [source.lastAllRequiredWeek, dest.lastAllRequiredWeek].filter(Boolean).sort().pop() || "",
    sentAt: [...(source.sentAt || []), ...(dest.sentAt || [])].sort((a, b) => a - b).slice(-30),
  };
  return {
    subscriptions: subs.filter((x) => x.email !== old && x.email !== next).concat([merged]),
    subscription: merged,
    merged: true,
  };
}
// Replace an address in a recipient list, de-duplicated (editing an
// admin alert address to one already listed merges the two entries).
function replaceEmailInList(list, oldEmail, newEmail) {
  const old = String(oldEmail || "").trim().toLowerCase();
  const next = String(newEmail || "").trim().toLowerCase();
  const emails = cleanEmails(list) || [];
  if (!emails.includes(old)) return emails;
  return cleanEmails(emails.map((e) => (e === old ? next : e))) || emails;
}
function removeEmailSubscription(list, identity, email) {
  return cleanEmailSubscriptions(list).filter(
    (x) => !(identity && x.identity === identity) && !(email && x.email === email)
  );
}
// Recipients minus excluded addresses (case-insensitive, de-duplicated):
// the send-level de-duplication between admin alerts and personal
// subscriptions, so one address never gets two emails for one event.
function excludeEmailRecipients(recipients, excluded) {
  const drop = new Set((excluded || []).filter(Boolean).map((e) => String(e).trim().toLowerCase()));
  return (cleanEmails(recipients) || []).filter((e) => !drop.has(e));
}
/* Admin view of every email subscription (Ben, 13 Dec 2026): who,
   address, preferences, week. Merges the current + next week blobs
   (subscriptions are synced between them, so one entry per address),
   resolves the display name from the vote identity, and flags
   addresses that also receive admin alerts. Admin-token only at the
   API layer; never part of public state. */
function adminEmailSubscriptionList(weekStates) {
  const byEmail = new Map();
  const nameByLower = new Map();
  let adminRecipients = new Set();
  let adminOwn = "";
  for (const { state } of weekStates || []) {
    for (const v of Object.values((state && state.votes) || {})) {
      const n = typeof v.name === "string" ? v.name.trim() : "";
      if (n) nameByLower.set(n.toLowerCase(), n);
    }
    if (state && state.notifications) {
      for (const e of cleanEmails(state.notifications.emails) || []) adminRecipients.add(e);
    }
    if (state && isValidEmail(state.adminNotificationEmail || "")) {
      adminOwn = String(state.adminNotificationEmail).trim().toLowerCase();
    }
  }
  for (const { week, state } of weekStates || []) {
    for (const sub of cleanEmailSubscriptions(state && state.emailSubscriptions)) {
      const existing = byEmail.get(sub.email);
      if (existing) {
        if (!existing.weeks.includes(week)) existing.weeks.push(week);
        continue;
      }
      let who = "Anonymous";
      let anonymous = true;
      const identity = sub.identity || "";
      if (identity.startsWith("name:")) {
        const key = identity.slice(5);
        who = nameByLower.get(key) || key;
        anonymous = false;
      } else if (identity.startsWith("admin:")) {
        who = "Admin (no vote yet)";
        anonymous = false;
      }
      byEmail.set(sub.email, {
        who,
        anonymous,
        email: sub.email,
        prefs: sub.prefs,
        subscribedWeek: sub.subscribedWeek || "",
        weeks: [week],
        updatedAt: sub.updatedAt || "",
        adminRecipient: adminRecipients.has(sub.email),
        isAdmin: !!adminOwn && sub.email === adminOwn,
      });
    }
  }
  return [...byEmail.values()].sort((a, b) => a.who.localeCompare(b.who) || a.email.localeCompare(b.email));
}
// Keep the other week's blob (current <-> next) in step, so a
// subscription saved on one page survives the rollover whichever
// blob becomes the main poll. The list just written wins wholesale
// (that is what makes deletions propagate). Never throws.
async function syncEmailSubscriptionsToOtherWeek(weekKey, subscriptions) {
  try {
    const current = nextSundayKey();
    const other = weekKey === current ? nextWeekKey() : weekKey === nextWeekKey() ? current : null;
    if (!other) return;
    await updateState(other, (s) => {
      s.emailSubscriptions = cleanEmailSubscriptions(subscriptions);
    });
  } catch (e) {
    console.error("syncEmailSubscriptionsToOtherWeek failed", e);
  }
}

/* ---------- Permissions ----------
   Defaults: results "everyone", vote "everyone", manage "admin-only",
   requests "allowed". `legacyManageMode` honours the pre-permissions
   `manageMode` field ("open" | "admin-only") on old blobs. */
const DEFAULT_PERMISSIONS = { results: "everyone", vote: "everyone", manage: "admin-only", requests: "allowed" };
function normalisePermissions(raw, legacyManageMode) {
  const p = raw && typeof raw === "object" ? raw : {};
  return {
    results: p.results === "admin" ? "admin" : "everyone",
    vote: p.vote === "admin" ? "admin" : "everyone",
    manage: p.manage === "open" || legacyManageMode === "open" ? "open" : "admin-only",
    requests: p.requests === "disabled" ? "disabled" : "allowed",
  };
}

/* ---------- Passcode (scrypt hash) + manage tokens (HMAC) ---------- */
function hashPasscode(passcode, salt) {
  return crypto.scryptSync(passcode, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
}
function makePasscodeRecord(passcode) {
  const salt = crypto.randomBytes(16).toString("hex");
  return { salt, hash: hashPasscode(passcode, salt), algo: "scrypt" };
}
function verifyPasscode(passcode, record) {
  if (!record || record.algo !== "scrypt") return false;
  try {
    const a = Buffer.from(hashPasscode(passcode, record.salt), "hex");
    const b = Buffer.from(record.hash, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) {
    return false;
  }
}
function issueManageToken(secret) {
  const expiry = Date.now() + 12 * 3600 * 1000; // 12 hours
  const sig = crypto.createHmac("sha256", secret).update(`manage:${expiry}`).digest("hex");
  return Buffer.from(`${expiry}.${sig}`).toString("base64url");
}
function verifyManageToken(token, secret) {
  if (!token || !secret) return false;
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const [expiryStr, sig] = decoded.split(".");
    const expiry = Number(expiryStr);
    if (!expiry || expiry < Date.now() || !sig) return false;
    const expected = crypto.createHmac("sha256", secret).update(`manage:${expiry}`).digest("hex");
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expected, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) {
    return false;
  }
}
function ensureManageSecret(state) {
  if (!state.manageSecret) state.manageSecret = crypto.randomBytes(32).toString("hex");
  return state.manageSecret;
}

/* ---------- Passcode verify rate limiting ----------
   After VERIFY_MAX_FAILED wrong guesses, further verify attempts are
   locked out for VERIFY_LOCK_MS. Only verify is throttled — voting and
   state reads are never affected. The counter lives in the shared state
   (passcodeAttempts) and resets on a successful verify. */
const VERIFY_MAX_FAILED = 5;
const VERIFY_LOCK_MS = 15 * 60 * 1000; // 15 minutes

// Seconds remaining on a lockout, or 0 when verify is allowed.
function verifyLockoutSeconds(attempts, nowMs) {
  if (!attempts || !attempts.lockedUntil) return 0;
  const until = Date.parse(attempts.lockedUntil);
  if (!until || until <= nowMs) return 0;
  return Math.ceil((until - nowMs) / 1000);
}

// The passcodeAttempts record after one more failed guess at nowMs.
// A lockout that has already expired starts a fresh count.
function nextFailedAttempts(attempts, nowMs) {
  const prev = attempts && typeof attempts === "object" ? attempts : { failed: 0, lockedUntil: null };
  const expired = prev.lockedUntil && Date.parse(prev.lockedUntil) <= nowMs;
  const failed = (expired ? 0 : prev.failed || 0) + 1;
  return {
    failed,
    lockedUntil: failed >= VERIFY_MAX_FAILED ? new Date(nowMs + VERIFY_LOCK_MS).toISOString() : null,
  };
}

module.exports = {
  ATTENDANCE,
  POLL1_QUESTION,
  DEFAULT_GAMES,
  OTHER_GAME,
  isOtherLine,
  normaliseOtherLine,
  cleanOtherSuggestion,
  MAX_OTHER_SUGGESTION,
  cleanDreamportPicks,
  MAX_DREAMPORT_PICKS,
  ensureOtherOption,
  nextSundayKey,
  londonDayOfWeek,
  nextWeekKey,
  resolveTargetWeek,
  syncDraftToNextWeek,
  syncBenPicksOrderToNextWeek,
  syncOtherEnabledToNextWeek,
  cleanDreamportAdmin,
  dreamportAccountIdHash,
  isDreamportAdmin,
  issueDreamportLinkTicket,
  verifyDreamportLinkTicket,
  syncDreamportAdminToNextWeek,
  DEFAULT_BEN_PICKS_ORDER,
  SUGGESTION_NAMES,
  cleanBenPicksOrder,
  canonicalSuggestionName,
  bumpBenPick,
  isProtectedVoter,
  pinOtherLast,
  sundayDateStr,
  poll2Question,
  votingDeadlineMs,
  weekResetMs,
  isVotingOpen,
  statePath,
  cloneGames,
  defaultState,
  normaliseState,
  readState,
  updateState,
  listWeeks,
  computeResults,
  cleanGames,
  cleanRequest,
  cleanDeviceId,
  cleanVoterName,
  cleanVoterNames,
  makeAnonToken,
  normaliseAnonToken,
  hashAnonToken,
  cleanAnonHash,
  addVoterNameIfNew,
  cleanOwnedGame,
  normaliseOwnedGames,
  publicOwnedGames,
  normaliseSteamLinks,
  publicSteamLinks,
  MAX_OWNED_GAMES_PER_VOTER,
  DEFAULT_VOTER_NAMES,
  MAX_VOTER_NAMES,
  isValidEmail,
  cleanEmails,
  MAX_NOTIFICATION_EMAILS,
  DEFAULT_NOTIFICATION_TOGGLES,
  NOTIFICATION_TOGGLE_KEYS,
  normaliseNotificationSettings,
  notificationEnabled,
  EMAIL_PREF_KEYS,
  cleanEmailPrefs,
  emailIdentity,
  cleanEmailSubscriptions,
  cleanEmailSendLog,
  upsertEmailSubscription,
  renameEmailSubscription,
  mergeEmailSubscriptions,
  replaceEmailInList,
  removeEmailSubscription,
  excludeEmailRecipients,
  adminEmailSubscriptionList,
  syncEmailSubscriptionsToOtherWeek,
  DEFAULT_REQUIRED_VOTERS,
  filterRequiredVotersToVoterNames,
  allVotesComplete,
  storeKeyForUrl,
  storeLabelForKey,
  storeLabelForUrl,
  distinctStoreKeys,
  isCrossPlatform,
  PLATFORM_KEYS,
  cleanPlatforms,
  platformKeysForGame,
  platformNamesForGame,
  unlinkedPlatformKeysForGame,
  isCrossPlatformGame,
  normaliseLinks,
  normaliseRequest,
  publicRequest,
  requestOwnerHash,
  DEFAULT_PERMISSIONS,
  normalisePermissions,
  hashPasscode,
  makePasscodeRecord,
  verifyPasscode,
  issueManageToken,
  verifyManageToken,
  ensureManageSecret,
  VERIFY_MAX_FAILED,
  VERIFY_LOCK_MS,
  verifyLockoutSeconds,
  nextFailedAttempts,
};
