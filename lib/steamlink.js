/* Steam account linking (Ben, 29 Nov 2026).
   One free Steam Web API key covers the whole site for everyone — it
   lives in the STEAM_API_KEY Vercel env var (Production) and is never
   stored in the repo, never logged, and never sent to clients. Each
   voter links their own Steam account (OpenID sign-in, or a SteamID /
   vanity URL they type in) and their Steam profile's Game details
   must be public, or Steam's API returns no games at all.
   No passwords are ever seen or stored: Steam OpenID sign-in happens
   entirely on steamcommunity.com; this site only ever receives the
   verified 64-bit SteamID back. Meta has no public API for reading a
   Quest library, so there is deliberately no Meta linking here.

   Steam Web API endpoints used (all server-side, key in query):
   - ISteamUser/ResolveVanityURL/v1 — vanity name -> steamid64
   - ISteamUser/GetPlayerSummaries/v2 — persona name + whether the
     profile is public (communityvisibilitystate 3 = public). This is
     what distinguishes "private profile" from "owns no games":
     GetOwnedGames on a private profile returns an empty response.
   - IPlayerService/GetOwnedGames/v1 — the library (include_appinfo
     gives names; include_played_free_games includes free games played).
   VR status is NOT in GetOwnedGames. It comes from the public store
   appdetails endpoint (no key needed): a game is marked VR only when
   its own store data lists a VR category ("VR Only" id 54, "VR
   Supported" id 53, "VR Support" id 31). Anything else is vr:false
   when store data says so, or vr:null when the store data could not
   be read — never guessed. (Id 53 matters: Demeo and Battlemarked
   carry "VR Supported" and were wrongly marked non-VR before it
   was included — verified live 29 Nov 2026.)
   Two appdetails quirks, both verified live: a request with more
   than one appid is rejected with a 400, so VR checks are one appid
   per request (with filters=categories, so the payload is tiny);
   and requests without a User-Agent are rejected too, so every
   fetch here sends one. Checks run in parallel and their results
   are cached in the Blob store (vr-cache.json, 30-day TTL), so a
   227-game library is checked across a few import rounds instead
   of timing out in one serverless call — each import resumes
   where the last one stopped. */
"use strict";

const crypto = require("crypto");

const STEAM_OPENID_URL = "https://steamcommunity.com/openid/login";
const STEAM_API_BASE = "https://api.steampowered.com";
const STORE_API_BASE = "https://store.steampowered.com/api/appdetails";
const FETCH_MS = 8000;
const VR_CHECK_BUDGET_MS = 8500;
const VR_CHECK_CONCURRENCY = 12;
const VR_CACHE_PATH = "vr-cache.json";
const VR_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const UA = "SundayVR-Poll/1.0 (+https://vr-multiplayer-poll.vercel.app/)";
// Steam's VR categories: 54 "VR Only", 53 "VR Supported", 31 "VR
// Support". Id 52 "Tracked Controller Support" is NOT VR on its own
// (many flat games carry it), and "SteamVR Collectibles" is not VR
// either (Dota 2 carries it and is not a VR game).
const VR_CATEGORY_IDS = new Set([31, 53, 54]);
const VR_CATEGORY_RE = /^vr (only|support|supported)$/i;
// Per-game hidden list, by Steam appid: games the owner has asked to
// keep off the shared owned-games lists. The Steam import skips them
// and a refresh purges them if they are already listed, so a
// re-import can never bring one back. Seeded with one appid (Ben,
// 29 Nov 2026). Nothing else is filtered: the import otherwise
// imports everything it can, exactly as before.
const HIDDEN_STEAM_APPIDS = new Set([3789400]);
function isHiddenAppId(appid) {
  return HIDDEN_STEAM_APPIDS.has(Number(appid));
}

function apiKey() {
  const k = process.env.STEAM_API_KEY;
  return typeof k === "string" && k.trim() ? k.trim() : null;
}
function isSteamConfigured() {
  return !!apiKey();
}

async function fetchJson(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || FETCH_MS);
  try {
    // A User-Agent is required: Steam's store endpoints reject
    // requests without one (verified live: 400 with no UA).
    const r = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": UA },
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error("steam " + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/* ---------- SteamID / vanity input ----------
   Accepts: a bare 17-digit SteamID64 (starts 7656), a bare vanity
   name, https://steamcommunity.com/profiles/<id64>,
   https://steamcommunity.com/id/<vanity>, or an OpenID claimed-id
   URL https://steamcommunity.com/openid/id/<id64>. Anything else
   (including a full store URL) is rejected, never guessed. */
function parseSteamInput(input) {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (!s || s.length > 200) return null;
  let m = s.match(/^https?:\/\/steamcommunity\.com\/profiles\/(\d+)\/?$/i);
  if (m) return { type: "steamid", steamid64: m[1] };
  m = s.match(/^https?:\/\/steamcommunity\.com\/id\/([A-Za-z0-9_-]+)\/?$/i);
  if (m) return { type: "vanity", vanity: m[1] };
  m = s.match(/^https?:\/\/steamcommunity\.com\/openid\/id\/(\d+)$/i);
  if (m) return { type: "steamid", steamid64: m[1] };
  if (/^7656\d{13}$/.test(s)) return { type: "steamid", steamid64: s };
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(s) && !/^\d+$/.test(s)) return { type: "vanity", vanity: s };
  return null;
}

async function resolveVanity(vanity) {
  const key = apiKey();
  if (!key) return null;
  try {
    const data = await fetchJson(
      `${STEAM_API_BASE}/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(key)}&vanityurl=${encodeURIComponent(vanity)}`
    );
    const r = data && data.response;
    if (r && r.success === 1 && typeof r.steamid === "string") return r.steamid;
    return null;
  } catch (e) {
    return null;
  }
}

async function getPlayerSummary(steamid64) {
  const key = apiKey();
  if (!key) return null;
  try {
    const data = await fetchJson(
      `${STEAM_API_BASE}/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${encodeURIComponent(steamid64)}`
    );
    const players = data && data.response && data.response.players;
    if (!Array.isArray(players) || !players.length) return null;
    const p = players[0];
    return {
      personaName: typeof p.personaname === "string" ? p.personaname : "",
      // communityvisibilitystate: 3 = public profile, 1 = private.
      isPublic: p.communityvisibilitystate === 3,
    };
  } catch (e) {
    return null;
  }
}

/* Returns { games: [{ appid, name, playtime_forever }], gameCount } or
   { private: true } when the profile is not public (Steam returns an
   empty response for a private profile, so the summary check above is
   what tells the two apart). */
async function getOwnedGames(steamid64) {
  const key = apiKey();
  if (!key) return { error: "not-configured" };
  const summary = await getPlayerSummary(steamid64);
  if (!summary) return { error: "not-found" };
  if (!summary.isPublic) return { private: true, personaName: summary.personaName };
  try {
    const data = await fetchJson(
      `${STEAM_API_BASE}/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(key)}&steamid=${encodeURIComponent(steamid64)}&include_appinfo=true&include_played_free_games=true&format=json`
    );
    const r = data && data.response;
    if (!r || !Array.isArray(r.games)) return { games: [], gameCount: 0, personaName: summary.personaName };
    return {
      games: r.games
        .filter((g) => g && typeof g.appid === "number" && typeof g.name === "string" && g.name.trim())
        .map((g) => ({ appid: g.appid, name: g.name.trim(), playtime_forever: g.playtime_forever || 0 })),
      gameCount: r.game_count || r.games.length,
      personaName: summary.personaName,
    };
  } catch (e) {
    return { error: "steam-error" };
  }
}

/* ---------- Persistent VR cache (Blob) ----------
   vr-cache.json: { flags: { "<appid>": true|false }, at: "<ISO>" }.
   VR status barely changes, so resolved flags are kept 30 days.
   Unknowns (null) are never cached — the next import retries them.
   Cache failures never fail an import; they just mean re-checking. */
async function readVrCache() {
  try {
    const { get } = require("@vercel/blob");
    const res = await get(VR_CACHE_PATH, { access: "private", useCache: false });
    if (!res) return {};
    const text = await new Response(res.stream).text();
    const data = JSON.parse(text);
    if (!data || typeof data.flags !== "object") return {};
    const at = data.at ? Date.parse(data.at) : 0;
    if (at && Date.now() - at > VR_CACHE_TTL_MS) return {};
    const out = {};
    for (const [k, v] of Object.entries(data.flags)) {
      if (typeof v === "boolean") out[k] = v;
    }
    return out;
  } catch (e) {
    return {};
  }
}
async function writeVrCache(flags) {
  try {
    const { put } = require("@vercel/blob");
    await put(VR_CACHE_PATH, JSON.stringify({ flags, at: new Date().toISOString() }), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
  } catch (e) {
    // Cache write failure is not an import failure.
  }
}

/* One appid's VR flag from Steam's store data. Single-appid request
   with filters=categories (multi-appid requests are rejected with a
   400, verified live). Returns true / false / null (no usable data). */
async function vrFlagForAppId(appid) {
  try {
    const data = await fetchJson(
      `${STORE_API_BASE}?appids=${appid}&cc=GB&l=en&filters=categories`,
      6000
    );
    const entry = data && data[String(appid)];
    const cats = entry && entry.success && entry.data && Array.isArray(entry.data.categories)
      ? entry.data.categories
      : null;
    if (!cats) return null;
    return cats.some(
      (c) =>
        c &&
        (VR_CATEGORY_IDS.has(c.id) ||
          (typeof c.description === "string" && VR_CATEGORY_RE.test(c.description.trim())))
    );
  } catch (e) {
    return null;
  }
}

/* VR flags from Steam's own store data, in parallel, inside a time
   budget (serverless functions must not hang on a 227-game library).
   Cached flags are used first; only uncached appids are fetched.
   Returns { flags: Map appid -> true/false/null, checked, fromCache,
   unresolved: [appid] } — unresolved are the appids whose VR status
   is still unknown after this round (budget ran out or the store
   did not answer); they are retried on the next import, never
   guessed. A game is VR only when its appdetails categories include
   a VR category (ids 54 / 53 / 31, see VR_CATEGORY_IDS above). */
async function vrFlagsForAppIds(appids, opts) {
  const budgetMs = (opts && opts.budgetMs) || VR_CHECK_BUDGET_MS;
  const started = Date.now();
  const ids = Array.from(new Set((appids || []).filter((n) => Number.isInteger(n))));
  const cache = await readVrCache();
  const flags = new Map();
  let fromCache = 0;
  const toCheck = [];
  for (const appid of ids) {
    if (Object.prototype.hasOwnProperty.call(cache, String(appid))) {
      flags.set(appid, cache[String(appid)]);
      fromCache++;
    } else {
      toCheck.push(appid);
    }
  }
  let checked = 0;
  const fresh = {};
  // Parallel workers: each pulls the next uncached appid until the
  // budget is spent. ~20 singles take ~2s at 10-way parallelism
  // (verified live), so a 227-game library needs a few import
  // rounds — the cache makes each round pick up where the last
  // stopped, and the client auto-continues until complete.
  let next = 0;
  async function worker() {
    while (next < toCheck.length) {
      if (Date.now() - started > budgetMs) return;
      const appid = toCheck[next++];
      const flag = await vrFlagForAppId(appid);
      if (Date.now() - started > budgetMs + 4000) return;
      checked++;
      if (flag === null) {
        flags.set(appid, null);
      } else {
        flags.set(appid, flag);
        fresh[String(appid)] = flag;
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(VR_CHECK_CONCURRENCY, toCheck.length || 1) }, () => worker())
  );
  const unresolved = ids.filter((a) => flags.get(a) === null || !flags.has(a));
  for (const appid of ids) if (!flags.has(appid)) flags.set(appid, null);
  if (Object.keys(fresh).length) {
    await writeVrCache({ ...cache, ...fresh });
  }
  return { flags, checked, fromCache, unresolved };
}

/* Steam appid of an owned-games entry, from its first link or any
   of its links — used only for the hidden-list purge. */
function steamAppIdFromEntry(g) {
  const urls = [g && g.link].concat(((g && g.links) || []).map((l) => l && l.url));
  for (const u of urls) {
    const m = String(u || "").match(/store\.steampowered\.com\/app\/(\d+)/);
    if (m) return Number(m[1]);
  }
  return null;
}

/* Import a Steam library into a voter's owned-games list — VR ONLY
   (Ben, 29 Nov 2026). `existing` is the voter's current owned list.
   Only games whose store data confirms VR support are added; non-VR
   games are counted in skippedNonVr and left out, and games whose VR
   status could not be determined in this round are counted in
   skippedUnknown and left out too — never guessed, never shown as
   VR. Existing entries are re-checked the same way: `removeNames`
   lists entries to drop — confirmed non-VR ones always, and unknown
   ones too once the check is complete (vrCheckComplete), so an old
   import's non-VR games are purged live. There is NO per-voter cap
   any more: every VR game in the library is imported.
   Hidden list: games on HIDDEN_STEAM_APPIDS are never added and are
   purged from the existing list on import, so a refresh can never
   bring one back. Why the site needs its own entry: marking a game
   private in Steam hides it from friends and the public profile, but
   GetOwnedGames still returns private-marked games when the request
   uses the owner's own API key — which is what this import does —
   so the Steam-private marking alone would not keep such a game off
   the site after a re-import. Everything else imports exactly as
   before: there is no content filtering of any kind here.
   Returns { added, alreadyHad, vrAdded, total, gameCount, vrTotal,
   nonVrCount, unknownCount, unknownNames, removedNonVr,
   removedUnknown, removedHidden, skippedHidden, removeNames,
   vrCheckComplete, vrCheckedCount, vrRemainingCount,
   skippedForCap: 0 } — `added` are the new entries to append,
   `total` is the list size after removals + additions. */
async function importLibrary(steamid64, existing) {
  const owned = await getOwnedGames(steamid64);
  if (owned.error) return { error: owned.error };
  if (owned.private) return { private: true, personaName: owned.personaName };
  const games = owned.games || [];
  const have = new Set((existing || []).map((g) => String(g.name || "").toLowerCase()));
  const { flags, checked, fromCache, unresolved } = await vrFlagsForAppIds(
    games.map((g) => g.appid)
  );
  const vrCheckComplete = unresolved.length === 0;
  const vrGames = games.filter((g) => flags.get(g.appid) === true && !isHiddenAppId(g.appid));
  const skippedHidden = games.filter((g) => isHiddenAppId(g.appid)).length;
  const nonVrCount = games.filter((g) => flags.get(g.appid) === false).length;
  const unknownGames = games.filter((g) => flags.get(g.appid) !== true && flags.get(g.appid) !== false);
  // Existing entries to purge: confirmed non-VR always; unknown
  // ones too, but only when the check is complete (so a transient
  // store failure never deletes a game that is actually VR); and
  // any entry on the hidden list, whatever its source — a refresh
  // must never bring a hidden game back.
  const removeNames = [];
  let removedNonVr = 0;
  let removedUnknown = 0;
  let removedHidden = 0;
  for (const g of existing || []) {
    const hiddenAppId = steamAppIdFromEntry(g);
    if (hiddenAppId && isHiddenAppId(hiddenAppId)) {
      removeNames.push(g.name);
      removedHidden++;
      continue;
    }
    if (g.source !== "steam") continue;
    const m = String(g.link || "").match(/store\.steampowered\.com\/app\/(\d+)/);
    if (!m) continue;
    const flag = flags.get(Number(m[1]));
    if (flag === false) {
      removeNames.push(g.name);
      removedNonVr++;
    } else if (flag !== true && vrCheckComplete) {
      removeNames.push(g.name);
      removedUnknown++;
    }
  }
  const removeSet = new Set(removeNames.map((n) => String(n).toLowerCase()));
  const keptExisting = (existing || []).filter((g) => !removeSet.has(String(g.name || "").toLowerCase()));
  const added = [];
  let alreadyHad = 0;
  for (const g of vrGames.slice().sort((a, b) => (b.playtime_forever || 0) - (a.playtime_forever || 0))) {
    if (have.has(g.name.toLowerCase())) {
      // Already listed — but if it was purged above as non-VR /
      // unknown, it is not "had" any more; re-add only if VR.
      if (removeSet.has(g.name.toLowerCase())) {
        added.push({
          name: g.name,
          link: `https://store.steampowered.com/app/${g.appid}/`,
          vr: true,
          source: "steam",
        });
      } else {
        alreadyHad++;
      }
      continue;
    }
    added.push({
      name: g.name,
      link: `https://store.steampowered.com/app/${g.appid}/`,
      vr: true,
      source: "steam",
    });
    have.add(g.name.toLowerCase());
  }
  return {
    added,
    alreadyHad,
    vrAdded: added.length,
    total: keptExisting.length + added.length,
    gameCount: owned.gameCount,
    vrTotal: vrGames.length,
    nonVrCount,
    unknownCount: unknownGames.length,
    unknownNames: unknownGames.slice(0, 10).map((g) => g.name),
    removedNonVr,
    removedUnknown,
    removedHidden,
    skippedHidden,
    removeNames,
    vrCheckComplete,
    vrCheckedCount: checked + fromCache,
    vrRemainingCount: unresolved.length,
    skippedForCap: 0,
    personaName: owned.personaName,
  };
}

/* ---------- Steam OpenID 2.0 sign-in ----------
   The user signs in on steamcommunity.com itself — this site never
   sees a Steam password. Steam redirects back to our callback with
   signed openid.* parameters; we verify them by POSTing them back to
   Steam with openid.mode=check_authentication and only trust the
   claimed ID when Steam answers is_valid:true. The `state` value in
   the return URL binds the callback to the voter + device that started
   the login: it is HMAC-signed with the manage secret (a random
   server-side secret, never sent to clients) and expires after 10
   minutes, so a callback URL cannot be replayed for another voter. */
function signState(secret, voter, deviceId) {
  const payload = JSON.stringify({ v: voter, d: deviceId, e: Date.now() + 10 * 60 * 1000 });
  const b64 = Buffer.from(payload, "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`steam:${b64}`).digest("hex");
  return `${b64}.${sig}`;
}
function verifyState(secret, token) {
  if (!token || !secret) return null;
  try {
    const [b64, sig] = String(token).split(".");
    if (!b64 || !sig) return null;
    const expected = crypto.createHmac("sha256", secret).update(`steam:${b64}`).digest("hex");
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (!payload || typeof payload.v !== "string" || !payload.v) return null;
    if (!payload.e || payload.e < Date.now()) return null;
    return { voter: payload.v, deviceId: typeof payload.d === "string" ? payload.d : "" };
  } catch (e) {
    return null;
  }
}
function buildLoginUrl(origin, voter, deviceId, stateToken) {
  const base = String(origin || "https://vr-multiplayer-poll.vercel.app").replace(/\/$/, "");
  const returnTo = `${base}/api/steam?action=callback&state=${encodeURIComponent(stateToken)}`;
  const params = new URLSearchParams({
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "checkid_setup",
    "openid.return_to": returnTo,
    "openid.realm": base + "/",
    "openid.identity": "http://specs.openid.net/auth/2.0/identifier_select",
    "openid.claimed_id": "http://specs.openid.net/auth/2.0/identifier_select",
  });
  return `${STEAM_OPENID_URL}?${params.toString()}`;
}
async function verifyOpenIdCallback(query) {
  // query: the raw query params Steam sent back (openid.* + state).
  const claimed = query["openid.claimed_id"] || query.claimed_id || "";
  const m = String(claimed).match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d+)$/);
  if (!m) return { error: "bad-claimed-id" };
  if (String(query["openid.mode"] || query.mode) !== "id_res") return { error: "bad-mode" };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (k === "action" || k === "state") continue;
    const key = k.startsWith("openid.") ? k : `openid.${k}`;
    params.append(key, String(v));
  }
  params.set("openid.mode", "check_authentication");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_MS);
  try {
    const r = await fetch(STEAM_OPENID_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: ctrl.signal,
    });
    const text = await r.text();
    if (!/^is_valid:true/m.test(text)) return { error: "not-valid" };
    return { steamid64: m[1] };
  } catch (e) {
    return { error: "steam-error" };
  } finally {
    clearTimeout(t);
  }
}

module.exports = {
  STEAM_OPENID_URL,
  isSteamConfigured,
  apiKey,
  parseSteamInput,
  resolveVanity,
  getPlayerSummary,
  getOwnedGames,
  vrFlagsForAppIds,
  importLibrary,
  isHiddenAppId,
  signState,
  verifyState,
  buildLoginUrl,
  verifyOpenIdCallback,
};
