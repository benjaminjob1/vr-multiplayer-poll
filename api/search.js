/* GET /api/search?q=<game name>
   Server-side store search (no keys, nothing paid). VR multiplayer
   games only: DLC, flat and single-player Steam results are filtered
   out using app-details type/categories (Ben, 27 Dec 2026). Steam is queried
   live via its public store suggest + app-details endpoints (see
   lib/steam.js); Meta Horizon has no public search API its results can
   be read from server-side (its search page is a JS shell — results
   load client-side via GraphQL), so Meta is returned only as a
   pre-filled search link, never as faked results. If Steam is
   unreachable, the reply still returns the Meta link plus a plain note. */
"use strict";

const { json } = require("../lib/http");
const Steam = require("../lib/steam");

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
    const html = await Steam.fetchText(
      `https://store.steampowered.com/search/suggest?term=${encodeURIComponent(q)}&f=games&cc=GB&l=en`
    );
    const matches = Steam.parseSuggest(html).slice(0, 8);
    steam = await Promise.all(
      matches.map(async (m) => {
        const [details, reviews] = await Promise.all([
          Steam.steamDetails(m.appid),
          Steam.steamReviews(m.appid),
        ]);
        if (!Steam.isVrMultiplayerGame(details)) return null;
        return {
          store: "steam",
          vr: true,
          multiplayer: true,
          appid: m.appid,
          name: m.name,
          url: m.url,
          image: (details && details.headerImage) || m.image,
          price: (details && details.price) || m.price,
          shortDescription: details ? details.shortDescription : null,
          trailer: details ? details.trailer : null,
          // Live review score + release year (Ben, 29 Nov 2026):
          // the rating line shows on search results the same way it
          // does on the suggested cards. Omitted when Steam doesn't
          // answer — a missing rating shows nothing, never a guess.
          steamScore: reviews ? reviews.score : null,
          steamReviews: reviews ? reviews.reviews : null,
          released: (details && details.released) || null,
        };
      })
    ).then((list) => list.filter(Boolean).slice(0, 5));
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
