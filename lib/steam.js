/* Shared Steam store lookup (no keys, nothing paid).
   Used by /api/search (live search results) and /api/request (resolve the
   Steam link for a requested game at request time). Steam is queried via
   its public store suggest + app-details endpoints.

   Meta Horizon has no public search API its results can be read from
   server-side (its search page is a JS shell — results load client-side
   via GraphQL), so a Meta link can never be resolved from a name here.
   Only real, verified links are ever returned — nothing is guessed. */
"use strict";

const UA = "SundayVR-Poll/1.0 (+https://vr-multiplayer-poll.vercel.app/)";
const FETCH_MS = 5000;

function decodeEntities(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function fetchText(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || FETCH_MS);
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/json" },
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error("store " + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function fetchJson(url, ms) {
  return JSON.parse(await fetchText(url, ms));
}

// Steam store suggest: HTML anchors with data-ds-appid, match_name,
// match_img <img src>, match_price. Parsed with regexes (no DOM here).
function parseSuggest(html) {
  const out = [];
  const re = /<a[^>]*data-ds-appid="(\d+)"[^>]*href="([^"]+)"[^>]*>[\s\S]*?<div class="match_name">([\s\S]*?)<\/div>[\s\S]*?<div class="match_img"><img src="([^"]+)"[^>]*>[\s\S]*?(?:<div class="match_price">([\s\S]*?)<\/div>)?/g;
  let m;
  while ((m = re.exec(html)) && out.length < 8) {
    out.push({
      appid: m[1],
      url: m[2].split("?")[0],
      name: decodeEntities(m[3]).trim(),
      image: m[4] || null,
      price: m[5] ? decodeEntities(m[5]).replace(/<[^>]+>/g, "").trim() : null,
    });
  }
  return out;
}

async function steamDetails(appid) {
  try {
    const data = await fetchJson(
      `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=GB&l=en`,
      FETCH_MS
    );
    const d = data && data[appid] && data[appid].success ? data[appid].data : null;
    if (!d) return null;
    const movie = (d.movies || [])[0] || null;
    // Release date, normalised to ISO ("2026-04-23") when Steam's
    // human date parses; null when it doesn't.
    let released = null;
    const rawDate = d.release_date && d.release_date.date;
    if (rawDate) {
      const t = Date.parse(rawDate);
      if (!Number.isNaN(t)) released = new Date(t).toISOString().slice(0, 10);
    }
    const categoryIds = (d.categories || []).map((c) => c && c.id).filter((id) => typeof id === "number");
    return {
      name: d.name || null,
      // DLC / multiplayer / VR filtering (Ben, 27 Dec 2026): search
      // only returns real games (type "game", never DLC) that are
      // VR (31 VR Support / 54 VR Only) and multiplayer (1, 9 Co-op,
      // 27 Cross-Platform, 36/38 Online PvP/Co-op, 49 PvP, 47/48).
      type: d.type || null,
      categoryIds,
      isVR: categoryIds.includes(31) || categoryIds.includes(54),
      isMultiplayer: [1, 9, 27, 36, 38, 47, 48, 49].some((id) => categoryIds.includes(id)),
      headerImage: d.header_image || null,
      shortDescription: d.short_description ? decodeEntities(d.short_description) : null,
      price:
        d.is_free ? "Free" : d.price_overview ? d.price_overview.final_formatted || null : null,
      released,
      trailer: movie
        ? {
            name: movie.name || "Trailer",
            thumbnail: movie.thumbnail || null,
            // Steam serves trailers as DASH/HLS streams, not direct mp4s,
            // so the trailer is a watch-on-Steam link, not an inline video.
            url: `https://store.steampowered.com/app/${appid}/`,
          }
        : null,
    };
  } catch (e) {
    return null;
  }
}

/* Steam review summary for an appid, from the public app-reviews
   endpoint (no key). Returns { score, reviews } where score is the
   % positive (rounded) and reviews the total review count, or null
   when Steam doesn't answer or the game has no reviews. */
async function steamReviews(appid, opts) {
  try {
    const input = { appid: Number(appid), languages: opts && opts.languages === "all" ? ["all"] : [], num_per_page: 1, purchase_type: opts && opts.purchaseType === 1 ? 1 : 0 };
    const data = await fetchJson(
      "https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?input_json=" + encodeURIComponent(JSON.stringify(input)),
      FETCH_MS
    );
    const q = data && data.response && data.response.query_summary;
    if (!q || !q.total_reviews) return null;
    return { score: Math.floor((100 * q.total_positive) / q.total_reviews), reviews: q.total_reviews };
  } catch (e) {
    return null;
  }
}

/* Review summary + release year for an appid, or null when either
   lookup fails. The two fetches run in parallel; a missing review
   summary still returns the release date (and vice versa). */
async function steamRating(appid, opts) {
  const [details, reviews] = await Promise.all([steamDetails(appid), steamReviews(appid, opts)]);
  if (!details && !reviews) return null;
  return {
    appid: String(appid),
    name: (details && details.name) || null,
    steamScore: reviews ? reviews.score : null,
    steamReviews: reviews ? reviews.reviews : null,
    released: (details && details.released) || null,
  };
}

/* Normalised name for matching: lower-case, parenthetical tags and emoji
   dropped, everything non-alphanumeric collapsed to spaces. */
function normaliseName(name) {
  return (name || "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, " ")
    .replace(/[^a-z0-9]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Conservative match: the names are equal, or every word of one is in the
// other ("Battlemarked" matches "Demeo x Dungeons & Dragons:
// Battlemarked"). The first suggest result is relevance-ranked, so this
// only ever confirms Steam's own top match — it never picks a different
// game. "Other" never matches: it would match any game with "other" in
// its name (e.g. "The Other Side").
function namesMatch(want, got) {
  const w = normaliseName(want);
  const g = normaliseName(got);
  if (!w || !g || w === "other" || g === "other") return false;
  if (w === g) return true;
  const wt = w.split(" ");
  const gt = g.split(" ");
  const gSet = new Set(gt);
  const wSet = new Set(wt);
  return wt.every((t) => gSet.has(t)) || gt.every((t) => wSet.has(t));
}

// Find a Steam store page for a game name, or null. Only Steam's top
// suggest match is considered, and only when namesMatch confirms it.
async function findSteamByName(name) {
  const term = (name || "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, " ")
    .trim();
  if (!term || normaliseName(term) === "other") return null;
  const html = await fetchText(
    `https://store.steampowered.com/search/suggest?term=${encodeURIComponent(term)}&f=games&cc=GB&l=en`
  );
  const first = parseSuggest(html)[0];
  if (!first || !namesMatch(term, first.name)) return null;
  const details = await steamDetails(first.appid);
  if (!details) return null;
  return {
    store: "steam",
    appid: first.appid,
    name: details.name || first.name,
    url: first.url,
    image: details.headerImage || first.image || null,
  };
}

function isVrMultiplayerGame(details) {
  return !!(details && details.type === "game" && details.isVR && details.isMultiplayer);
}

module.exports = {
  isVrMultiplayerGame,
  UA,
  FETCH_MS,
  decodeEntities,
  fetchText,
  fetchJson,
  parseSuggest,
  steamDetails,
  steamReviews,
  steamRating,
  normaliseName,
  namesMatch,
  findSteamByName,
};
