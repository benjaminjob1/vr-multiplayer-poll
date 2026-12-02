/* GET /api/resolve?link=<store URL>
   Resolve one pasted store link to the game's real name, so the
   owned-games form can auto-fill the game name (Ben, 29 Nov 2026).
   Only real titles from the stores are ever returned — nothing is
   guessed from a URL slug.

   Steam: the appid in the URL is looked up via Steam's own
   app-details API (lib/steam.js steamDetails).

   Meta Quest: slug URLs (…/experiences/<slug>/<id>/) return a 400
   error page to a server fetch, but the numeric-only form
   (…/experiences/<id>/) returns 200 with a real <title> — so the
   numeric id is extracted and that form is fetched, and the title
   ("<Name> on Meta Quest | Quest VR Games | Meta Store") is
   stripped back to just the name. If Meta won't give a title, the
   reply says found:false rather than inventing a name from the
   slug.

   This endpoint only fills in the NAME. It never adds a link to
   the form: a Steam link is only ever added when the voter taps
   "Add Steam link" on a suggestion (Ben, 29 Nov 2026) — typing a
   name must not silently claim Steam ownership. */
"use strict";

const { json } = require("../lib/http");
const Steam = require("../lib/steam");

function steamAppIdFromUrl(url) {
  const m = String(url || "").match(/store\.steampowered\.com\/app\/(\d+)/i);
  return m ? m[1] : null;
}

// Meta Quest store URL: …/experiences/<slug>/<id>/, …/experiences/<id>/
// or oculus.com/experiences/quest/<id>/. The trailing numeric id is
// what the store itself keys on; the slug is decoration.
function metaExperienceIdFromUrl(url) {
  const m = String(url || "").match(
    /(?:meta\.com|oculus\.com)\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?experiences\/(?:quest\/)?(?:[^/?#]+\/)?(\d+)\/?(?:[?#]|$)/i
  );
  return m ? m[1] : null;
}

// "<Name> on Meta Quest | Quest VR Games | Meta Store" -> "<Name>".
// An error page ("Error | Meta Store") has no usable title.
function metaTitleToName(title) {
  const t = Steam.decodeEntities(String(title || "").trim());
  if (!t || /^error\b/i.test(t)) return null;
  const m = t.match(/^(.*?)\s+on Meta Quest(?:\s*\||$)/i);
  const name = (m ? m[1] : t.split("|")[0] || "").trim();
  return name && !/^error\b/i.test(name) ? name : null;
}

async function resolveMeta(id) {
  const html = await Steam.fetchText(`https://www.meta.com/experiences/${id}/`, 8000);
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return null;
  return metaTitleToName(m[1]);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  const url = new URL(req.url, "http://localhost");
  const link = (url.searchParams.get("link") || "").trim();
  if (!link || link.length > 500) return json(res, 400, { error: "bad-link" });
  let parsed;
  try {
    parsed = new URL(link);
  } catch (e) {
    return json(res, 400, { error: "bad-link" });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return json(res, 400, { error: "bad-link" });
  }
  const host = parsed.hostname.toLowerCase();

  // Steam link -> real name from Steam's app-details.
  const appid = steamAppIdFromUrl(link);
  if (appid && host.includes("steampowered.com")) {
    try {
      const details = await Steam.steamDetails(appid);
      if (details && details.name) {
        return json(res, 200, { found: true, store: "steam", name: details.name, url: link, appid });
      }
    } catch (e) {
      // Fall through to found:false below.
    }
    return json(res, 200, { found: false, store: "steam", reason: "steam-unreachable" });
  }

  // Meta Quest link -> real name from the store page title.
  const metaId = metaExperienceIdFromUrl(link);
  if (metaId && (host === "meta.com" || host.endsWith(".meta.com") || host === "oculus.com" || host.endsWith(".oculus.com"))) {
    try {
      const name = await resolveMeta(metaId);
      if (name) return json(res, 200, { found: true, store: "meta", name, url: link, appid: metaId });
    } catch (e) {
      // Fall through to found:false below.
    }
    return json(res, 200, { found: false, store: "meta", reason: "meta-unreachable" });
  }

  return json(res, 200, { found: false, reason: "not-a-store-link" });
};
