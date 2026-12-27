/* Dreamport integration (27 Dec 2026). Dreamport is the Somnium
   Space game catalogue at https://dreamport.benjob.me. It sends no
   CORS headers, so the browser cannot read it directly; this
   function proxies the two things the poll needs, server-side.

   GET /api/state?dreamport=1
     Catalogue: { games: [{ id, name, steamAppId, multiplayer, kind,
     status, image, price, score and play facts }], source }.
     CDN-cached for an hour with stale-while-revalidate, like the
     suggested ratings. 502 { error } when Dreamport cannot be
     reached or answers nonsense; the vote page then just shows a
     browse link and voting carries on as normal.

   POST /api/state?dreamport=exchange { action: "exchange", code }
     Shared-account handoff: Dreamport sends the voter back to the
     poll with a one-time ?dreamport-code=, and the poll exchanges it
     here for { token, user: { name, ... } } via Dreamport's
     POST /api/account { action: "handoff-exchange", code }.
     The code and the returned token are never stored and never
     logged on this side; the token lives only in the voter's
     browser (localStorage), and is never sent to /api/vote.
     Dreamport's status and body are passed through as they are. */
"use strict";

const { json, readJsonBody } = require("./http");

const DREAMPORT_ORIGIN = "https://dreamport.benjob.me";
const TIMEOUT_MS = 8000;
// One-time handoff codes: opaque, so only the shape is checked here
// (a single token, no spaces or control characters). Dreamport
// decides whether a well-shaped code is real, fresh and unused.
const CODE_RE = /^[A-Za-z0-9._~+/=-]{8,512}$/;

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...(options || {}), signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function slimText(v, max) {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max || 120) : null;
}
function slimNum(v) {
  return typeof v === "number" && isFinite(v) ? v : null;
}
function slimUrl(v) {
  return typeof v === "string" && /^https:\/\//.test(v) && v.length <= 500 ? v : null;
}
// Full-details fields (27 Dec 2026): the vote page shows Dreamport
// options with the same details as normal games, so the proxy now
// carries the catalogue's cover, price, score and play facts too.
// Personal marks (owned/played/notes/readyBy) are never proxied.
function slimGame(g) {
  if (!g || typeof g !== "object") return null;
  const id = typeof g.id === "string" ? g.id.trim() : "";
  const name = typeof g.name === "string" ? g.name.trim() : "";
  if (!id || !name) return null;
  return {
    id,
    name,
    steamAppId:
      typeof g.steamAppId === "string" && g.steamAppId
        ? g.steamAppId
        : typeof g.steamAppId === "number" && g.steamAppId > 0
          ? String(g.steamAppId)
          : null,
    multiplayer: slimText(g.multiplayer, 60),
    kind: slimText(g.kind, 40),
    status: slimText(g.status, 40),
    image: slimUrl(g.image),
    price: slimNum(g.price),
    priceInitial: slimNum(g.priceInitial),
    discount: slimNum(g.discount),
    steamScore: slimNum(g.steamScore),
    steamReviews: slimNum(g.steamReviews),
    avatarReady: slimText(g.avatarReady, 40),
    requirements: slimText(g.requirements, 300),
    comfort: slimText(g.comfort, 40),
    modRisk: slimText(g.modRisk, 40),
    controller: slimText(g.controller, 60),
    playStyle: slimText(g.playStyle, 60),
    ageRating: slimNum(g.ageRating),
    installSizeGB: slimNum(g.installSizeGB),
    downloadSizeGB: slimNum(g.downloadSizeGB),
    platforms: Array.isArray(g.platforms)
      ? g.platforms.filter((x) => typeof x === "string").map((x) => x.slice(0, 40)).slice(0, 8)
      : [],
    source: slimUrl(g.source),
  };
}

async function handleCatalogue(req, res) {
  let data;
  try {
    const upstream = await fetchWithTimeout(DREAMPORT_ORIGIN + "/api/games", {
      headers: { Accept: "application/json" },
    });
    if (!upstream.ok) return json(res, 502, { error: "dreamport-unavailable" });
    data = await upstream.json();
  } catch (e) {
    return json(res, 502, { error: "dreamport-unavailable" });
  }
  if (!data || !Array.isArray(data.games)) {
    return json(res, 502, { error: "dreamport-unavailable" });
  }
  const games = data.games.map(slimGame).filter(Boolean);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  return res.end(JSON.stringify({ games, source: DREAMPORT_ORIGIN }));
}

/* Server-side handoff exchange, shared by the voter proxy below
   and Manage unlock (api/manage.js). Returns { status, data } or
   null when Dreamport cannot be reached / answers nonsense.
   Never logs: the code and reply carry credentials. */
async function exchangeCode(code) {
  if (typeof code !== "string" || !CODE_RE.test(code.trim())) return null;
  let upstream, text;
  try {
    upstream = await fetchWithTimeout(DREAMPORT_ORIGIN + "/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "handoff-exchange", code: code.trim() }),
    });
    text = await upstream.text();
  } catch (e) { return null; }
  try { return { status: upstream.status, data: JSON.parse(text) }; }
  catch (e) { return null; }
}

async function handleExchange(req, res) {
  const body = await readJsonBody(req);
  if (!body || body.action !== "exchange") return json(res, 400, { error: "bad-action" });
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!CODE_RE.test(code)) return json(res, 400, { error: "bad-code" });
  let upstream;
  let text;
  try {
    upstream = await fetchWithTimeout(DREAMPORT_ORIGIN + "/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "handoff-exchange", code }),
    });
    text = await upstream.text();
  } catch (e) {
    // No logging here: the request and reply carry credentials.
    return json(res, 502, { error: "dreamport-unavailable" });
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return json(res, 502, { error: "dreamport-unavailable" });
  }
  // Pass Dreamport's status and body through untouched (token + user
  // on success, its own error shape on failure). json() sets
  // Cache-Control: no-store, so the token is never CDN-cached.
  return json(res, upstream.status, data);
}

/* Folded into /api/state (see there) to stay within the Hobby
   12-serverless-function limit, like email unsubscribe. */
module.exports = { handleCatalogue, handleExchange, exchangeCode, DREAMPORT_ORIGIN };
