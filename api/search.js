/* GET /api/search?q=<game name>
   Server-side store search (no keys, nothing paid). Steam is queried
   live via its public store suggest + app-details endpoints; Meta
   Horizon has no public search API its results can be read from
   server-side (its search page is a JS shell — results load client-side
   via GraphQL), so Meta is returned only as a pre-filled search link,
   never as faked results. If Steam is unreachable, the reply still
   returns the Meta link plus a plain note. */
"use strict";

const { json } = require("../lib/http");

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
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/json" }, signal: ctrl.signal });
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
      `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=GB&l=en&filters=name,header_image,short_description,movies,price_overview,is_free`,
      FETCH_MS
    );
    const d = data && data[appid] && data[appid].success ? data[appid].data : null;
    if (!d) return null;
    const movie = (d.movies || [])[0] || null;
    return {
      headerImage: d.header_image || null,
      shortDescription: d.short_description ? decodeEntities(d.short_description) : null,
      price:
        d.is_free ? "Free" : d.price_overview ? d.price_overview.final_formatted || null : null,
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

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  const url = new URL(req.url, "http://localhost");
  const q = (url.searchParams.get("q") || "").trim();
  if (!q || q.length > 120) return json(res, 400, { error: "bad-query" });

  const metaSearchUrl = `https://www.meta.com/en-gb/experiences/search/?q=${encodeURIComponent(q)}`;
  const meta = {
    available: false,
    searchUrl: metaSearchUrl,
    note: "Meta Horizon has no public search API — results can't be listed here. Use the link to search on Meta Horizon.",
  };

  let steam = [];
  let steamError = null;
  try {
    const html = await fetchText(
      `https://store.steampowered.com/search/suggest?term=${encodeURIComponent(q)}&f=games&cc=GB&l=en`
    );
    const matches = parseSuggest(html).slice(0, 5);
    steam = await Promise.all(
      matches.map(async (m) => {
        const details = await steamDetails(m.appid);
        return {
          store: "steam",
          appid: m.appid,
          name: m.name,
          url: m.url,
          image: (details && details.headerImage) || m.image,
          price: (details && details.price) || m.price,
          shortDescription: details ? details.shortDescription : null,
          trailer: details ? details.trailer : null,
        };
      })
    );
  } catch (e) {
    steamError = "Steam search is unreachable right now — try again in a bit.";
  }

  return json(res, 200, {
    query: q,
    steam,
    steamError,
    meta,
  });
};
