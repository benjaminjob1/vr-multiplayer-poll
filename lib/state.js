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
const { get, put, head, list } = require("@vercel/blob");

const ATTENDANCE = ["Yes ✅", "Maybe 🤷", "No ❌"];
const POLL1_QUESTION = "🎮 What VR game?";
const MAX_RETRIES = 6;

const OTHER_GAME = {
  line: "Other (comment below) 💬",
  tag: "Your call",
  blurb:
    "Something else entirely? Drop the suggestion in the group chat and we'll see who's up for it.",
  links: [],
};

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
  OTHER_GAME,
];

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
// Sunday 10:00 London for the given week key, as a UTC timestamp.
function votingDeadlineMs(weekKey) {
  const [y, m, d] = weekKey.split("-").map(Number);
  return londonWallToUtc(y, m, d, 10, 0);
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

/* ---------- State shape ---------- */
function statePath(weekKey) {
  return `state-${weekKey}.json`;
}
function cloneGames(list) {
  return (list || []).map((g) => ({
    line: g.line || "",
    tag: g.tag || "",
    blurb: g.blurb || "",
    links: (g.links || []).map((l) => ({ label: l.label || "", url: l.url || "" })),
  }));
}
function defaultState(weekKey, seedGames) {
  return {
    week: weekKey,
    games: cloneGames(seedGames || DEFAULT_GAMES),
    votes: {}, // deviceId -> { games: [lines], attendance, updatedAt }
    requests: [], // { id, name, link, why, by, status, createdAt }
    nextWeek: { games: null }, // draft for next week; null = same as this week
    passcode: null, // { salt, hash, algo } — never a plain-text passcode
    manageSecret: null, // random hex, signs manage unlock tokens; never sent to clients
    passcodeAttempts: null, // { failed, lockedUntil } — verify rate limiting; null = no failures recorded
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
    // when the voter chooses one.
    voterNames: [...DEFAULT_VOTER_NAMES],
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
      votes[deviceId] = {
        games: Array.isArray(v.games) ? v.games.filter((g) => typeof g === "string") : [],
        attendance: typeof v.attendance === "string" ? v.attendance : "",
        name: cleanVoterName(v.name) || "",
        updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : "",
      };
    }
  }
  return {
    week: weekKey,
    games: Array.isArray(s.games) && s.games.length ? cloneGames(s.games) : cloneGames(DEFAULT_GAMES),
    votes,
    requests: Array.isArray(s.requests) ? s.requests.map(normaliseRequest).filter(Boolean) : [],
    nextWeek:
      s.nextWeek && typeof s.nextWeek === "object"
        ? { games: s.nextWeek.games ? cloneGames(s.nextWeek.games) : null }
        : { games: null },
    passcode: s.passcode || null,
    manageSecret: typeof s.manageSecret === "string" ? s.manageSecret : null,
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
    requiredVoters: migrateRequiredVoters(s.requiredVoters),
    allVotesNotified: s.allVotesNotified === true,
    voterNames: Array.isArray(s.voterNames)
      ? cleanVoterNames(s.voterNames) || [...DEFAULT_VOTER_NAMES]
      : [...DEFAULT_VOTER_NAMES],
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
          passcode: norm.passcode,
          manageSecret: norm.manageSecret,
          passcodeAttempts: norm.passcodeAttempts,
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
    state.passcode = carry.passcode;
    state.manageSecret = carry.manageSecret;
    state.passcodeAttempts = carry.passcodeAttempts;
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

async function listWeeks() {
  const { blobs } = await list({ prefix: "state-", limit: 100 });
  const weeks = blobs
    .map((b) => b.pathname.replace(/^state-/, "").replace(/\.json$/, ""))
    .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w))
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
  state.games.forEach((g) => {
    gameCounts[g.line] = 0;
    gameNames[g.line] = [];
    gameAnon[g.line] = 0;
  });
  const att = { "Yes ✅": 0, "Maybe 🤷": 0, "No ❌": 0 };
  const attNames = { "Yes ✅": [], "Maybe 🤷": [], "No ❌": [] };
  const attAnon = { "Yes ✅": 0, "Maybe 🤷": 0, "No ❌": 0 };
  for (const v of Object.values(state.votes || {})) {
    const name = typeof v.name === "string" ? v.name.trim() : "";
    (v.games || []).forEach((line) => {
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
    })),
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
    why: typeof r.why === "string" ? r.why : "",
    by: typeof r.by === "string" ? r.by : "",
    status: typeof r.status === "string" ? r.status : "pending",
    createdAt: typeof r.createdAt === "string" ? r.createdAt : "",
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
    out.push({
      line: g.line.trim(),
      tag: typeof g.tag === "string" ? g.tag.slice(0, 80) : "",
      blurb: typeof g.blurb === "string" ? g.blurb.slice(0, 500) : "",
      links,
    });
  }
  return out;
}
function cleanRequest(input) {
  if (!input || typeof input.name !== "string" || !input.name.trim() || input.name.length > 120) return null;
  const link = typeof input.link === "string" ? input.link.trim() : "";
  if (link && (!isHttpUrl(link) || link.length > 500)) return null;
  return {
    name: input.name.trim(),
    link,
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
const NOTIFICATION_TOGGLE_KEYS = ["newVote", "voteChanged", "allVotes", "gameRequest", "saturdayReminder"];
const DEFAULT_NOTIFICATION_TOGGLES = {
  newVote: true,
  voteChanged: true,
  allVotes: true,
  gameRequest: true,
  saturdayReminder: true,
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
  ensureOtherOption,
  nextSundayKey,
  sundayDateStr,
  poll2Question,
  votingDeadlineMs,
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
  DEFAULT_VOTER_NAMES,
  MAX_VOTER_NAMES,
  isValidEmail,
  cleanEmails,
  MAX_NOTIFICATION_EMAILS,
  DEFAULT_NOTIFICATION_TOGGLES,
  NOTIFICATION_TOGGLE_KEYS,
  normaliseNotificationSettings,
  notificationEnabled,
  DEFAULT_REQUIRED_VOTERS,
  allVotesComplete,
  storeKeyForUrl,
  storeLabelForKey,
  storeLabelForUrl,
  distinctStoreKeys,
  isCrossPlatform,
  normaliseLinks,
  normaliseRequest,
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
