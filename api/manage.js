/* Manage API — the only place the shared poll can be changed for everyone.
   GET  /api/manage            -> { passcodeSet } (no token needed)
   GET  /api/manage?weeks=1    -> past weeks + results (Bearer token needed)
   POST /api/manage { action, ... }
     setup          { passcode }            first run only; sets the passcode
     verify         { passcode }            returns an unlock token
     set-games      { token, games }        replace this week's games
     approve-request { token, id }          request -> approved, added to next-week draft
     reject-request  { token, id }          request -> not picked
     set-next-week  { token, games }        replace the next-week draft
   The passcode is stored only as a scrypt hash in the private Blob state.
   Unlock tokens are HMAC-signed with a secret that lives only in that
   state blob, are valid for 12 hours, and are kept in sessionStorage. */
"use strict";

const { json, readJsonBody, bearerToken } = require("../lib/http");
const S = require("../lib/state");

function authed(state, req, body) {
  const token = (body && body.token) || bearerToken(req);
  return S.verifyManageToken(token, state.manageSecret);
}

module.exports = async function handler(req, res) {
  const week = S.nextSundayKey();

  if (req.method === "GET") {
    try {
      const url = new URL(req.url, "http://localhost");
      const { state } = await S.readState(week);
      if (url.searchParams.get("weeks") !== "1") {
        return json(res, 200, { passcodeSet: !!state.passcode });
      }
      if (!authed(state, req, null)) return json(res, 401, { error: "unauthorised" });
      const weeks = await S.listWeeks();
      return json(res, 200, { weeks });
    } catch (e) {
      console.error("GET /api/manage failed", e);
      return json(res, 500, { error: "manage-unavailable" });
    }
  }

  if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });

  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return json(res, 400, { error: "bad-json" });
  }

  try {
    if (body.action === "setup") {
      if (typeof body.passcode !== "string" || body.passcode.length < 4 || body.passcode.length > 128) {
        return json(res, 400, { error: "passcode-too-short" });
      }
      const { state } = await S.readState(week);
      if (state.passcode) return json(res, 409, { error: "passcode-already-set" });
      const updated = await S.updateState(week, (s) => {
        s.passcode = S.makePasscodeRecord(body.passcode);
        S.ensureManageSecret(s);
      });
      const token = S.issueManageToken(updated.manageSecret);
      return json(res, 200, { ok: true, token });
    }

    if (body.action === "verify") {
      const { state } = await S.readState(week);
      if (!state.passcode) return json(res, 409, { error: "no-passcode-set" });
      if (!S.verifyPasscode(body.passcode, state.passcode)) {
        return json(res, 401, { error: "wrong-passcode" });
      }
      // Persist the signing secret if this state predates it, so the
      // token issued here stays valid for later calls.
      const hadSecret = !!state.manageSecret;
      const token = S.issueManageToken(S.ensureManageSecret(state));
      if (!hadSecret) {
        await S.updateState(week, (s) => {
          S.ensureManageSecret(s);
        });
      }
      return json(res, 200, { ok: true, token });
    }

    // All remaining actions need a valid unlock token.
    const { state } = await S.readState(week);
    if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });

    if (body.action === "set-games") {
      const games = S.cleanGames(body.games);
      if (!games) return json(res, 400, { error: "bad-games" });
      await S.updateState(week, (s) => {
        s.games = games;
      });
      return json(res, 200, { ok: true });
    }

    if (body.action === "approve-request") {
      const updated = await S.updateState(week, (s) => {
        const r = s.requests.find((x) => x.id === body.id);
        if (!r) return;
        r.status = "approved";
        if (!s.nextWeek.games) s.nextWeek.games = S.cloneGames(s.games);
        const line = r.name.trim();
        if (!s.nextWeek.games.some((g) => g.line === line)) {
          s.nextWeek.games.push({
            line,
            tag: r.by ? "Requested by " + r.by : "Requested by the group",
            blurb: r.why || "",
            links: r.link ? [{ label: "Store", url: r.link }] : [],
          });
        }
      });
      const found = updated.requests.some((r) => r.id === body.id);
      if (!found) return json(res, 404, { error: "request-not-found" });
      return json(res, 200, { ok: true, nextWeekDraft: updated.nextWeek.games });
    }

    if (body.action === "reject-request") {
      const updated = await S.updateState(week, (s) => {
        const r = s.requests.find((x) => x.id === body.id);
        if (r) r.status = "not-picked";
      });
      if (!updated.requests.some((r) => r.id === body.id)) {
        return json(res, 404, { error: "request-not-found" });
      }
      return json(res, 200, { ok: true });
    }

    if (body.action === "set-next-week") {
      const games = S.cleanGames(body.games);
      if (!games) return json(res, 400, { error: "bad-games" });
      await S.updateState(week, (s) => {
        s.nextWeek.games = games;
      });
      return json(res, 200, { ok: true });
    }

    return json(res, 400, { error: "unknown-action" });
  } catch (e) {
    console.error("POST /api/manage failed", e);
    return json(res, 500, { error: "manage-failed" });
  }
};
