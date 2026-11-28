/* GET /api/media?line=<poll game line>&steam=<appid, optional>
   Cover image + trailer for one poll game, for the vote page.
   Source is Steam's public app-details endpoint (header image + first
   trailer). Results are cached server-side in the private Blob store
   (media-cache.json, one entry per game, 7-day TTL) so the vote page
   doesn't hammer Steam on every load. If no Steam media can be found
   for a game, { found: false } is returned and the vote card falls back
   to its plain text form — never a broken image. No keys, nothing paid. */
"use strict";

const { get, put } = require("@vercel/blob");
const { json } = require("../lib/http");

const UA = "SundayVR-Poll/1.0 (+https://vr-multiplayer-poll.vercel.app/)";
const FETCH_MS = 5000;
const CACHE_PATH = "media-cache.json";
const CACHE_TTL_MS = 7 * 24 * 3600 * 1000; // 7 days

function cacheKey(line) {
  return (line || "").replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
}

// The "Other (comment below)" poll option is text-only: it must never
// pick up another game's cover art or trailer. "Other" on its own matches
// real Steam games (e.g. "The Other Side"), so it is excluded by name.
function isOtherOption(line) {
  const t = (line || "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return t === "other";
}

async function fetchJson(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || FETCH_MS);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal });
    if (!r.ok) throw new Error("store " + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function readCache() {
  try {
    const res = await get(CACHE_PATH, { access: "private", useCache: false });
    if (!res) return {};
    return JSON.parse(await new Response(res.stream).text());
  } catch (e) {
    return {};
  }
}

async function writeCache(cache) {
  try {
    await put(CACHE_PATH, JSON.stringify(cache), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
  } catch (e) {
    // Cache write failure must never break the media response.
    console.error("media cache write failed", e);
  }
}

async function steamMediaByAppId(appid) {
  const data = await fetchJson(
    `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=GB&l=en`,
    FETCH_MS
  );
  const d = data && data[appid] && data[appid].success ? data[appid].data : null;
  if (!d || !d.header_image) return null;
  const movie = (d.movies || [])[0] || null;
  return {
    found: true,
    store: "steam",
    appid: String(appid),
    name: d.name || null,
    image: d.header_image,
    storeUrl: `https://store.steampowered.com/app/${appid}/`,
    trailer: movie
      ? { name: movie.name || "Trailer", thumbnail: movie.thumbnail || null, url: `https://store.steampowered.com/app/${appid}/` }
      : null,
  };
}

async function steamMediaByName(name) {
  const html = await (async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), FETCH_MS);
    try {
      const r = await fetch(
        `https://store.steampowered.com/search/suggest?term=${encodeURIComponent(name)}&f=games&cc=GB&l=en`,
        { headers: { "User-Agent": UA }, signal: ctrl.signal }
      );
      if (!r.ok) throw new Error("store " + r.status);
      return await r.text();
    } finally {
      clearTimeout(t);
    }
  })();
  const m = html.match(/data-ds-appid="(\d+)"/);
  if (!m) return null;
  return steamMediaByAppId(m[1]);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  const url = new URL(req.url, "http://localhost");
  const line = (url.searchParams.get("line") || "").trim();
  const steamAppId = (url.searchParams.get("steam") || "").trim();
  if (!line || line.length > 120) return json(res, 400, { error: "bad-line" });
  const key = cacheKey(line);
  const now = Date.now();

  const cache = await readCache();
  if (isOtherOption(line)) {
    // Never serve store media for the text-only Other option, and drop
    // any stale cached entry from before this exclusion existed.
    if (cache[key]) {
      delete cache[key];
      await writeCache(cache);
    }
    return json(res, 200, { found: false, line, cached: false });
  }
  const hit = cache[key];
  if (hit && hit.fetchedAt && now - Date.parse(hit.fetchedAt) < CACHE_TTL_MS) {
    return json(res, 200, { ...hit, cached: true });
  }

  let media = null;
  try {
    if (/^\d+$/.test(steamAppId)) media = await steamMediaByAppId(steamAppId);
    if (!media) {
      // Clean the poll line down to a searchable game name: drop the
      // parenthetical tag ("(Demeo x D&D)"), emoji and stray punctuation.
      const term = line
        .replace(/\(.*?\)/g, " ")
        .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, " ")
        .replace(/[^\w\s:&'\-]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (term) media = await steamMediaByName(term);
    }
  } catch (e) {
    media = null;
  }

  if (!media) return json(res, 200, { found: false, line, cached: false });
  const entry = { ...media, line, fetchedAt: new Date(now).toISOString() };
  cache[key] = entry;
  await writeCache(cache);
  return json(res, 200, { ...entry, cached: false });
};
