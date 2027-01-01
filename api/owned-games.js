/* /api/owned-games — per-voter owned VR games (Ben, 29 Nov 2026).
   GET  -> { ownedGames, voterNames } (public; deviceIds stripped,
           each entry flagged `mine` for the requesting device).
   POST -> { action: "add"|"remove"|"edit", voter, name, link?, links?[], deviceId, token? }
   Anyone can list games they own: the voter name comes from the
   shared voterNames list or is typed freely — a first-time custom
   name joins voterNames here too, exactly as when voting (same
   helper, same dedupe, so it then becomes pickable as a Required
   voter). Links are validated as http(s) URLs only, never invented.
   One game can carry several store links (Steam + Meta, ... — Ben,
   29 Nov 2026): `links` is the list, `link` is kept as the first
   link for older clients. Adding a game that is already on the
   voter's list does NOT error — the new link(s) are merged into
   the existing entry, so a Steam-imported game can gain its Meta
   link afterwards. "edit" replaces an entry's links (same VR
   checks, same ownership rule). VR-ONLY: a manual add/edit is
   only accepted when its VR status can be confirmed — a Steam
   store link is checked against Steam's own store data (VR
   categories), a Meta Quest store link counts as VR (the Quest
   store only lists VR apps; localised URLs such as
   /en-gb/experiences/... count too). A link from another known
   store (e.g. PlayStation) does not confirm VR on its own, but is
   fine as an extra link once another link has confirmed the game
   is VR. Anything else (no link, or a Steam game whose store data
   says non-VR / cannot be read) is rejected with `not-vr` /
   `vr-unknown`, so a non-VR game can never pollute the list.
   Removing or editing an entry is allowed only when the voter
   named in the request is the entry's owner AND the device that
   added it (deviceId match) or an admin with a valid manage
   token — other voters can see the list but not edit it, and the
   lookup is scoped to that voter's own list, so a same-named game
   on another voter's list can never shadow it. Owned games are
   not votes: there is no voting-open check, and they survive the
   weekly rollover like voterNames. */
"use strict";

const { json, readJsonBody, bearerToken } = require("../lib/http");
const S = require("../lib/state");
const { addTombstone } = require("../lib/tombstones");
const SL = require("../lib/steamlink");

function steamAppIdFromUrl(url) {
  const m = String(url || "").match(/store\.steampowered\.com\/app\/(\d+)/);
  return m ? Number(m[1]) : null;
}
function isMetaQuestUrl(url) {
  // Meta Quest store URLs may carry an optional locale segment before
  // /experiences/ (e.g. /en-gb/experiences/..., /de-de/experiences/...).
  // Previously this required /experiences/ immediately after the
  // domain, so localised links such as Battlemarked's
  // /en-gb/experiences/... were wrongly rejected as vr-unknown.
  // Still anchored to meta.com, and still requires /experiences/,
  // so non-Meta domains and other Meta pages do not pass.
  return /^https?:\/\/(www\.)?meta\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?experiences\//i.test(String(url || ""));
}

// VR-only gate for a set of store links. Returns null when the game
// is confirmed VR, or "not-vr" / "vr-unknown" (the 400 error to
// answer with). Every Steam link is checked against Steam's own
// store data; a Meta Quest link confirms VR by itself; a link from
// another known store (e.g. PlayStation) confirms nothing on its
// own, but is fine as an extra link once another link has confirmed
// the game is VR.
async function verifyOwnedLinks(links) {
  if (!links || !links.length) return "vr-unknown";
  let vrConfirmed = false;
  const steamIds = [];
  for (const l of links) {
    if (isMetaQuestUrl(l.url)) vrConfirmed = true;
    else {
      const appid = steamAppIdFromUrl(l.url);
      if (appid) steamIds.push(appid);
    }
  }
  if (steamIds.length) {
    const { flags } = await SL.vrFlagsForAppIds([...new Set(steamIds)], { budgetMs: 6000 });
    for (const appid of steamIds) {
      const flag = flags.get(appid);
      if (flag === false) return "not-vr";
      if (flag !== true) return "vr-unknown";
      vrConfirmed = true;
    }
  }
  return vrConfirmed ? null : "vr-unknown";
}

// Ownership lookup shared by edit/remove: the entry must sit on the
// named voter's own list. Scoped to that voter's list — a same-named
// game on another voter's list must never shadow it (that is what
// made removing Andrew's Battlemarked fail while Benjamin's
// Steam-imported Battlemarked was listed first).
function findOwnedEntry(state, canonicalVoter, name) {
  const list = (state.ownedGames && state.ownedGames[canonicalVoter]) || [];
  return list.find((g) => g.name.toLowerCase() === String(name || "").toLowerCase()) || null;
}

module.exports = async function handler(req, res) {
  try {
    const week = S.nextSundayKey();
    if (req.method === "GET") {
      const url = new URL(req.url, "http://localhost");
      const deviceId = S.cleanDeviceId(url.searchParams.get("deviceId")) || "";
      const { state } = await S.readState(week);
      return json(res, 200, {
        ownedGames: S.publicOwnedGames(state.ownedGames, deviceId),
        voterNames: state.voterNames || [],
      });
    }
    if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      return json(res, 400, { error: "bad-json" });
    }
    const action = body.action;
    if (action !== "add" && action !== "remove" && action !== "edit") {
      return json(res, 400, { error: "bad-action" });
    }
    const voter = S.cleanVoterName(body.voter);
    if (!voter) return json(res, 400, { error: "bad-voter" });
    const deviceId = S.cleanDeviceId(body.deviceId);
    if (!deviceId) return json(res, 400, { error: "bad-device" });
    const token = (body && body.token) || bearerToken(req);
    const { state } = await S.readState(week);
    const isAdmin = S.verifyManageToken(token, state.manageSecret);
    // Use the canonical voter-name spelling when the name already
    // exists in voterNames (any casing), so "andrew" and "Andrew"
    // share one owned-games list instead of two.
    const canonicalVoter =
      (state.voterNames || []).find((n) => String(n).trim().toLowerCase() === voter.toLowerCase()) || voter;
    // Benjamin Job's list is passcode-gated (Ben, 29 Nov 2026): every
    // mutation of it — add, edit, remove — needs the Manage unlock
    // token, like the bump button. The client hides his controls when
    // locked, but this is the real enforcement: without a valid token
    // the request is refused here, whatever the client sent. Other
    // voters' lists keep the existing name-picker + device gate.
    if (S.isProtectedVoter(canonicalVoter) && !isAdmin) {
      return json(res, 401, { error: "unauthorised" });
    }
    if (action === "add") {
      const cleaned = S.cleanOwnedGame({ name: body.name, link: body.link, links: body.links });
      if (!cleaned) return json(res, 400, { error: "bad-game" });
      const vrError = await verifyOwnedLinks(cleaned.links);
      if (vrError) return json(res, 400, { error: vrError });
      cleaned.vr = true;
      cleaned.source = "manual";
      const updated = await S.updateState(week, (s) => {
        // A custom name typed here joins voterNames, as when voting.
        s.voterNames = S.addVoterNameIfNew(s.voterNames, canonicalVoter);
        if (!s.ownedGames) s.ownedGames = {};
        const list = s.ownedGames[canonicalVoter] || [];
        const existing = list.find((g) => g.name.toLowerCase() === cleaned.name.toLowerCase());
        if (existing) {
          // Already owned (e.g. Steam-imported): merge any new store
          // links into the existing entry instead of erroring — the
          // game stays listed once, with all its links (Ben, 29 Nov
          // 2026). Adding the same link again changes nothing.
          const have = new Set();
          const merged = [];
          for (const l of existing.links || []) {
            if (l && l.url && !have.has(l.url)) { have.add(l.url); merged.push({ url: l.url, label: l.label || S.storeLabelForUrl(l.url) }); }
          }
          if (existing.link && !have.has(existing.link)) {
            have.add(existing.link);
            merged.unshift({ url: existing.link, label: S.storeLabelForUrl(existing.link) });
          }
          for (const l of cleaned.links) {
            if (!have.has(l.url)) { have.add(l.url); merged.push(l); }
          }
          existing.links = merged;
          existing.link = merged.length ? merged[0].url : existing.link;
          existing.vr = true;
          return;
        }
        s.ownedGames[canonicalVoter] = [
          ...list,
          { ...cleaned, deviceId, addedAt: new Date().toISOString() },
        ];
      });
      return json(res, 200, {
        ok: true,
        ownedGames: S.publicOwnedGames(updated.ownedGames, deviceId),
        voterNames: updated.voterNames || [],
      });
    }
    // edit/remove: only the entry's owner, by voter name AND by the
    // device that added it (or an admin). The voter named in the
    // request must be the voter whose list holds the entry — asking
    // to edit/remove someone else's game by naming them is refused,
    // and so is touching your own named game from a different device.
    // The lookup is scoped to that voter's own list.
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return json(res, 400, { error: "bad-game" });
    const entry = findOwnedEntry(state, canonicalVoter, name);
    if (!entry) return json(res, 404, { error: "not-found" });
    if (!isAdmin && entry.deviceId !== deviceId) {
      return json(res, 403, { error: "not-yours" });
    }
    if (action === "edit") {
      // Replace the entry's store links (e.g. add a Meta link to a
      // Steam-imported game). Same VR checks as add, same ownership
      // rule. The name itself is the key and is not renamed here.
      const cleaned = S.cleanOwnedGame({ name, link: body.link, links: body.links });
      if (!cleaned || !cleaned.links.length) return json(res, 400, { error: "bad-game" });
      const vrError = await verifyOwnedLinks(cleaned.links);
      if (vrError) return json(res, 400, { error: vrError });
      const updated = await S.updateState(week, (s) => {
        const found = findOwnedEntry(s, canonicalVoter, name);
        if (!found) return;
        found.links = cleaned.links;
        found.link = cleaned.links[0].url;
        found.vr = true;
      });
      return json(res, 200, {
        ok: true,
        ownedGames: S.publicOwnedGames(updated.ownedGames, deviceId),
        voterNames: updated.voterNames || [],
      });
    }
    const updated = await S.updateState(week, (s) => {
      const l = (s.ownedGames && s.ownedGames[canonicalVoter]) || [];
      s.ownedGames = s.ownedGames || {};
      s.ownedGames[canonicalVoter] = l.filter((g) => g.name.toLowerCase() !== name.toLowerCase());
      addTombstone(s, "ownedGame", canonicalVoter + "|" + name);
    });
    return json(res, 200, {
      ok: true,
      ownedGames: S.publicOwnedGames(updated.ownedGames, deviceId),
      voterNames: updated.voterNames || [],
    });
  } catch (e) {
    console.error("GET/POST /api/owned-games failed", e);
    return json(res, 500, { error: "owned-games-failed" });
  }
};
