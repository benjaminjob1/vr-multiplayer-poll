/* /api/steam — Steam account linking for per-voter owned games
   (Ben, 29 Nov 2026). One free Steam Web API key covers the whole
   site (STEAM_API_KEY env var, Production) — it is never stored in
   the repo, never logged, and never sent to clients. Until Ben adds
   that key, every link/import attempt answers `steam-not-configured`
   and the games page says so plainly.
   - GET  ?action=status  -> { configured, links } (public links only;
     deviceIds stripped). No key needed to read this.
   - GET  ?action=login&voter&deviceId -> 302 to Steam OpenID sign-in.
     The user signs in on steamcommunity.com itself — this site never
     sees a Steam password. Requires the API key to be set (the link
     is useless without it, and the key also signs nothing here).
   - GET  ?action=callback&openid...&state=... -> verifies the OpenID
     response with Steam (check_authentication), imports the library,
     stores the link, 302s back to /games.html?steam=linked.
   - POST { action:"link", voter, steamInput, deviceId } -> resolve a
     typed SteamID / vanity URL, check the profile is public, import.
   - POST { action:"import", voter, deviceId, token? } -> re-import
     the library for an already-linked voter (linking device or admin).
   - POST { action:"unlink", voter, deviceId, token? } -> remove the
     link (linking device or admin). Owned games already imported are
     kept — they are the voter's list; remove them individually.
   Meta linking is deliberately not built: Meta offers no public API
   for reading a Quest library, and the games page says so. */
"use strict";

const { json, readJsonBody, bearerToken } = require("../lib/http");
const S = require("../lib/state");
const { addTombstone } = require("../lib/tombstones");
const SL = require("../lib/steamlink");

function originOf(req) {
  const host = req.headers && (req.headers.host || req.headers["x-forwarded-host"]);
  if (!host) return "https://vr-multiplayer-poll.vercel.app";
  const proto = (req.headers["x-forwarded-proto"] || "https").split(",")[0].trim() || "https";
  return `${proto}://${host}`;
}
function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  res.end();
}
function gamesRedirect(voter, kind, reason) {
  const q = new URLSearchParams({ steam: kind });
  if (voter) q.set("voter", voter);
  if (reason) q.set("reason", reason);
  return `/games.html?${q.toString()}`;
}

module.exports = async function handler(req, res) {
  try {
    const week = S.nextSundayKey();
    const url = new URL(req.url, "http://localhost");
    const action = url.searchParams.get("action") || "";

    /* ---------- GET: status ---------- */
    if (req.method === "GET" && action === "status") {
      const { state } = await S.readState(week);
      return json(res, 200, {
        configured: SL.isSteamConfigured(),
        links: S.publicSteamLinks(state.steamLinks),
      });
    }

    /* ---------- GET: start OpenID login ---------- */
    if (req.method === "GET" && action === "login") {
      if (!SL.isSteamConfigured()) {
        return json(res, 503, { error: "steam-not-configured" });
      }
      const voter = S.cleanVoterName(url.searchParams.get("voter"));
      const deviceId = S.cleanDeviceId(url.searchParams.get("deviceId"));
      if (!voter || !deviceId) return json(res, 400, { error: "bad-voter" });
      // The OpenID state token is HMAC-signed with the manage secret
      // (random, server-side only, never sent to clients). Persist it
      // first if this state has never had one, so the callback — which
      // may land on another serverless instance — can verify it.
      let { state } = await S.readState(week);
      let secret = state.manageSecret;
      if (!secret) {
        const updated = await S.updateState(week, (s) => { S.ensureManageSecret(s); });
        secret = updated.manageSecret;
      }
      const stateToken = SL.signState(secret, voter, deviceId);
      return redirect(res, SL.buildLoginUrl(originOf(req), voter, deviceId, stateToken));
    }

    /* ---------- GET: OpenID callback ---------- */
    if (req.method === "GET" && action === "callback") {
      const query = {};
      url.searchParams.forEach((v, k) => { query[k] = v; });
      const { state } = await S.readState(week);
      const bound = SL.verifyState(state.manageSecret, query.state);
      if (!bound) return redirect(res, gamesRedirect("", "error", "bad-state"));
      const verified = await SL.verifyOpenIdCallback(query);
      if (verified.error) return redirect(res, gamesRedirect(bound.voter, "error", verified.error));
      if (!SL.isSteamConfigured()) return redirect(res, gamesRedirect(bound.voter, "error", "not-configured"));
      const voter = bound.voter;
      const canonicalVoter =
        (state.voterNames || []).find((n) => String(n).trim().toLowerCase() === voter.toLowerCase()) || voter;
      const existing = (state.ownedGames && state.ownedGames[canonicalVoter]) || [];
      const imported = await SL.importLibrary(verified.steamid64, existing);
      if (imported.error) return redirect(res, gamesRedirect(voter, "error", imported.error));
      if (imported.private) return redirect(res, gamesRedirect(voter, "error", "profile-private"));
      await S.updateState(week, (s) => {
        s.voterNames = S.addVoterNameIfNew(s.voterNames, canonicalVoter);
        const link = {
          steamid64: verified.steamid64,
          personaName: imported.personaName || "",
          source: "openid",
          deviceId: bound.deviceId,
          linkedAt: new Date().toISOString(),
        };
        s.steamLinks = S.normaliseSteamLinks(s.steamLinks || {});
        s.steamLinks[canonicalVoter] = link;
        // VR-only purge: drop existing entries the import found to
        // be non-VR (or, once the check is complete, undetermined).
        const drop = new Set((imported.removeNames || []).map((n) => String(n).toLowerCase()));
        const list = ((s.ownedGames && s.ownedGames[canonicalVoter]) || []).filter(
          (g) => !drop.has(String(g.name || "").toLowerCase())
        );
        if (!s.ownedGames) s.ownedGames = {};
        s.ownedGames[canonicalVoter] = [
          ...list,
          ...imported.added.map((g) => ({ ...g, deviceId: bound.deviceId, addedAt: new Date().toISOString() })),
        ];
      });
      return redirect(res, gamesRedirect(voter, "linked"));
    }

    /* ---------- POST: link / import / unlink ---------- */
    if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      return json(res, 400, { error: "bad-json" });
    }
    const postAction = body.action;
    if (postAction !== "link" && postAction !== "import" && postAction !== "unlink") {
      return json(res, 400, { error: "bad-action" });
    }
    if (!SL.isSteamConfigured()) {
      return json(res, 503, { error: "steam-not-configured" });
    }
    const voter = S.cleanVoterName(body.voter);
    const deviceId = S.cleanDeviceId(body.deviceId);
    if (!voter || !deviceId) return json(res, 400, { error: "bad-voter" });
    const token = (body && body.token) || bearerToken(req);
    const { state } = await S.readState(week);
    const isAdmin = S.verifyManageToken(token, state.manageSecret);
    const canonicalVoter =
      (state.voterNames || []).find((n) => String(n).trim().toLowerCase() === voter.toLowerCase()) || voter;
    const existingLink = (state.steamLinks || {})[canonicalVoter] || null;

    // Benjamin Job's list is passcode-gated (Ben, 29 Nov 2026): a
    // Steam import or (re-)link writes straight into his owned
    // games, so both need the Manage unlock token, like the bump
    // button. Unlink is untouched — it only removes the link, never
    // a game. The OpenID sign-in/callback flow is untouched too:
    // signing in on Steam's own site is the authentication there.
    if ((postAction === "import" || postAction === "link") && S.isProtectedVoter(canonicalVoter) && !isAdmin) {
      return json(res, 401, { error: "unauthorised" });
    }

    if (postAction === "unlink") {
      if (!existingLink) return json(res, 404, { error: "not-linked" });
      if (!isAdmin && existingLink.deviceId !== deviceId) {
        return json(res, 403, { error: "not-yours" });
      }
      const updated = await S.updateState(week, (s) => {
        const links = S.normaliseSteamLinks(s.steamLinks || {});
        delete links[canonicalVoter];
        s.steamLinks = links;
        addTombstone(s, "steamLink", canonicalVoter);
      });
      return json(res, 200, { ok: true, links: S.publicSteamLinks(updated.steamLinks) });
    }

    if (postAction === "import") {
      if (!existingLink) return json(res, 404, { error: "not-linked" });
      if (!isAdmin && existingLink.deviceId !== deviceId) {
        return json(res, 403, { error: "not-yours" });
      }
      const existing = (state.ownedGames && state.ownedGames[canonicalVoter]) || [];
      const imported = await SL.importLibrary(existingLink.steamid64, existing);
      if (imported.error) return json(res, 502, { error: imported.error });
      if (imported.private) return json(res, 403, { error: "profile-private" });
      const updated = await S.updateState(week, (s) => {
        const drop = new Set((imported.removeNames || []).map((n) => String(n).toLowerCase()));
        const list = ((s.ownedGames && s.ownedGames[canonicalVoter]) || []).filter(
          (g) => !drop.has(String(g.name || "").toLowerCase())
        );
        if (!s.ownedGames) s.ownedGames = {};
        s.ownedGames[canonicalVoter] = [
          ...list,
          ...imported.added.map((g) => ({ ...g, deviceId, addedAt: new Date().toISOString() })),
        ];
      });
      return json(res, 200, {
        ok: true,
        imported: imported.added.length,
        alreadyHad: imported.alreadyHad,
        vrAdded: imported.vrAdded,
        total: imported.total,
        gameCount: imported.gameCount,
        vrTotal: imported.vrTotal,
        nonVrCount: imported.nonVrCount,
        unknownCount: imported.unknownCount,
        removedNonVr: imported.removedNonVr,
        removedUnknown: imported.removedUnknown,
        removedHidden: imported.removedHidden || 0,
        skippedHidden: imported.skippedHidden || 0,
        vrCheckComplete: imported.vrCheckComplete,
        vrCheckedCount: imported.vrCheckedCount,
        vrRemainingCount: imported.vrRemainingCount,
        skippedForCap: 0,
        personaName: imported.personaName || existingLink.personaName || "",
        ownedGames: S.publicOwnedGames(updated.ownedGames, deviceId),
        links: S.publicSteamLinks(updated.steamLinks),
      });
    }

    // link: resolve a typed SteamID / vanity URL, check the profile is
    // public, then import the library and store the link.
    const parsed = SL.parseSteamInput(body.steamInput);
    if (!parsed) return json(res, 400, { error: "bad-steam-input" });
    let steamid64 = parsed.type === "steamid" ? parsed.steamid64 : null;
    if (parsed.type === "vanity") {
      steamid64 = await SL.resolveVanity(parsed.vanity);
      if (!steamid64) return json(res, 404, { error: "not-found" });
    }
    const existing = (state.ownedGames && state.ownedGames[canonicalVoter]) || [];
    const imported = await SL.importLibrary(steamid64, existing);
    if (imported.error) return json(res, 502, { error: imported.error });
    if (imported.private) return json(res, 403, { error: "profile-private" });
    const updated = await S.updateState(week, (s) => {
      s.voterNames = S.addVoterNameIfNew(s.voterNames, canonicalVoter);
      s.steamLinks = S.normaliseSteamLinks(s.steamLinks || {});
      s.steamLinks[canonicalVoter] = {
        steamid64,
        personaName: imported.personaName || "",
        source: "manual",
        deviceId,
        linkedAt: new Date().toISOString(),
      };
      const drop = new Set((imported.removeNames || []).map((n) => String(n).toLowerCase()));
      const list = ((s.ownedGames && s.ownedGames[canonicalVoter]) || []).filter(
        (g) => !drop.has(String(g.name || "").toLowerCase())
      );
      if (!s.ownedGames) s.ownedGames = {};
      s.ownedGames[canonicalVoter] = [
        ...list,
        ...imported.added.map((g) => ({ ...g, deviceId, addedAt: new Date().toISOString() })),
      ];
    });
    return json(res, 200, {
      ok: true,
      imported: imported.added.length,
      alreadyHad: imported.alreadyHad,
      vrAdded: imported.vrAdded,
      total: imported.total,
      gameCount: imported.gameCount,
      vrTotal: imported.vrTotal,
      nonVrCount: imported.nonVrCount,
      unknownCount: imported.unknownCount,
      removedNonVr: imported.removedNonVr,
      removedUnknown: imported.removedUnknown,
      removedHidden: imported.removedHidden || 0,
      skippedHidden: imported.skippedHidden || 0,
      vrCheckComplete: imported.vrCheckComplete,
      vrCheckedCount: imported.vrCheckedCount,
      vrRemainingCount: imported.vrRemainingCount,
      skippedForCap: 0,
      personaName: imported.personaName || "",
      ownedGames: S.publicOwnedGames(updated.ownedGames, deviceId),
      voterNames: updated.voterNames || [],
      links: S.publicSteamLinks(updated.steamLinks),
    });
  } catch (e) {
    console.error("GET/POST /api/steam failed", e);
    return json(res, 500, { error: "steam-failed" });
  }
};
