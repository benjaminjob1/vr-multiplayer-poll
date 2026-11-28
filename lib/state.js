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
    line: "Other (comment below) 💬",
    tag: "Your call",
    blurb:
      "Something else entirely? Drop the suggestion in the group chat and we'll see who's up for it.",
    links: [],
  },
];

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
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
function normaliseState(raw, weekKey) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    week: weekKey,
    games: Array.isArray(s.games) && s.games.length ? cloneGames(s.games) : cloneGames(DEFAULT_GAMES),
    votes: s.votes && typeof s.votes === "object" ? s.votes : {},
    requests: Array.isArray(s.requests) ? s.requests : [],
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

/* Read this week's state, seeding it from last week's next-week draft when
   this is a new week. Returns { state, etag } (etag null if not yet stored). */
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
        // The draft already contains any requests Ben approved last week.
        if (norm.nextWeek.games) seedGames = norm.nextWeek.games;
        carry = {
          permissions: norm.permissions,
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

/* ---------- Results ---------- */
function computeResults(state) {
  const voters = Object.keys(state.votes || {}).length;
  const gameCounts = {};
  state.games.forEach((g) => {
    gameCounts[g.line] = 0;
  });
  const att = { "Yes ✅": 0, "Maybe 🤷": 0, "No ❌": 0 };
  for (const v of Object.values(state.votes || {})) {
    (v.games || []).forEach((line) => {
      if (line in gameCounts) gameCounts[line] += 1;
      else gameCounts[line] = 1;
    });
    if (v.attendance in att) att[v.attendance] += 1;
  }
  return {
    voters,
    games: state.games.map((g) => ({ line: g.line, count: gameCounts[g.line] || 0 })),
    attendance: att,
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
