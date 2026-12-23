/* GET /api/ratings?appid=<id> or ?name=<game name>
   POST /api/ratings { games: [{ name, appid?, links? }] } (max 20)
   Live Steam review score + review count + release year for games
   that aren't in the baked ratings.js data (e.g. a voter's owned game
   or a new request). Fetched live from Steam's public app-reviews and
   app-details endpoints at request time (no key, nothing paid).
   A game Steam can't confirm returns { found: false } — never a
   made-up rating. Results are cached in memory for an hour, so a page
   that looks up many games doesn't hammer Steam on every load. */
"use strict";

const { json, readJsonBody } = require("../lib/http");
const Steam = require("../lib/steam");
const SUGGESTED = require("../lib/suggested-ratings.json");

const CACHE_MS = 60 * 60 * 1000;
const cache = new Map();
let suggestedCache = null; // { at, body } 6h in-memory, CDN headers in vercel.json // key "appid:<id>" or "name:<norm>" -> { at, value }

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}
function cacheSet(key, value) {
  cache.set(key, { at: Date.now(), value });
}

function appidFromLinks(links) {
  for (const l of links || []) {
    const url = typeof l === "string" ? l : (l && l.url) || "";
    const m = String(url).match(/store\.steampowered\.com\/app\/(\d+)/);
    if (m) return m[1];
  }
  return null;
}

async function ratingFor(game) {
  const name = (game && game.name) || "";
  const appid = (game && game.appid) || appidFromLinks(game && game.links);
  if (appid) {
    const key = "appid:" + appid;
    const hit = cacheGet(key);
    if (hit) return hit;
    const r = await Steam.steamRating(appid);
    const value = r && (r.steamScore !== null || r.released)
      ? { found: true, name: r.name || name, appid: String(appid), steamScore: r.steamScore, steamReviews: r.steamReviews, released: r.released }
      : { found: false, name, appid: String(appid) };
    cacheSet(key, value);
    return value;
  }
  if (!name || Steam.normaliseName(name) === "other") return { found: false, name };
  const key = "name:" + Steam.normaliseName(name);
  const hit = cacheGet(key);
  if (hit) return hit;
  let value = { found: false, name };
  try {
    const found = await Steam.findSteamByName(name);
    if (found) {
      const r = await Steam.steamRating(found.appid);
      if (r && (r.steamScore !== null || r.released)) {
        value = { found: true, name: r.name || found.name, appid: String(found.appid), steamScore: r.steamScore, steamReviews: r.steamReviews, released: r.released };
      }
    }
  } catch (e) {
    value = { found: false, name };
  }
  cacheSet(key, value);
  return value;
}

module.exports = async function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.searchParams.get("suggested") === "1") {
    if (suggestedCache && Date.now() - suggestedCache.at < 6 * 60 * 60 * 1000) {
      res.statusCode = 200; res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
      return res.end(suggestedCache.body);
    }
    const ratings = await Promise.all(SUGGESTED.map(async (g) => {
      const r = await Steam.steamReviews(g.appid, g);
      const ok = r && r.score >= 0 && r.score <= 100 && r.reviews > 0 && Math.abs(r.score - g.steamScore) <= 5 && r.reviews >= g.steamReviews * 0.95;
      return { name: g.name, appid: g.appid, steamScore: ok ? r.score : g.steamScore, steamReviews: ok ? r.reviews : g.steamReviews, live: !!ok };
    }));
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
    const body = JSON.stringify({ ratings, updatedAt: new Date().toISOString() });
    suggestedCache = { at: Date.now(), body };
    return res.end(body);
  }
  if (req.method === "GET") {
    const appid = url.searchParams.get("appid");
    const name = url.searchParams.get("name");
    if (!appid && !name) return json(res, 400, { error: "bad-query" });
    const rating = await ratingFor({ name: name || "", appid: appid || null });
    return json(res, 200, rating);
  }
  if (req.method === "POST") {
    // Vercel already parses the JSON body (req.body) — readJsonBody
    // prefers it and falls back to the raw stream.
    const parsed = await readJsonBody(req);
    const games = Array.isArray(parsed.games) ? parsed.games.slice(0, 20) : [];
    const ratings = await Promise.all(games.map((g) => ratingFor(g)));
    return json(res, 200, { ratings });
  }
  return json(res, 405, { error: "method-not-allowed" });
};
