/* POST /api/request { name, link?, why?, by?, deviceId? }
   POST /api/request { action: "cancel", id, deviceId }
   Cancel removes your own still-pending request: only the device that
   made it (owner hash stored at request time) can cancel it, and an
   approved/not-picked request can no longer be cancelled this way.
   Anyone can suggest a game for a future Sunday — unless game requests
   are disabled (permissions.requests === "disabled"), in which case new
   requests are rejected with 403 requests-disabled. Existing requests
   stay visible either way. It starts as "pending"; Ben approves or
   declines it from the Manage page.

   Cross-platform: at request time the server resolves the other stores
   for the same game and stores every real link found on the request, so
   the vote page can show them too. Steam is searched by name via
   lib/steam.js (its top suggest match, only when the name matches).
   Meta Horizon has no public search API, so a Meta link can only ever
   come from the request itself — it is never guessed or fabricated.
   A request is cross-platform only when 2+ distinct known stores were
   actually found; one store means one link and no cross-platform claim.
   The optional requester name comes from the shared voterNames picker
   (or a typed custom name): a first-time custom name joins voterNames
   here too, exactly as when voting — case-insensitive dedupe, trimmed,
   no blank/anonymous — so it is pickable next time.
   A failed store lookup never blocks the request — it just saves with
   the link(s) already known. */
"use strict";

const crypto = require("node:crypto");
const { json, readJsonBody } = require("../lib/http");
const S = require("../lib/state");
const Steam = require("../lib/steam");
const Notify = require("../lib/notify");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });
  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return json(res, 400, { error: "bad-json" });
  }
  const week = S.nextSundayKey();
  if (body && body.action === "cancel") {
    const ownerHash = S.requestOwnerHash(body.deviceId);
    if (!ownerHash || typeof body.id !== "string" || !body.id) {
      return json(res, 400, { error: "bad-request" });
    }
    try {
      const { state } = await S.readState(week);
      const target = (state.requests || []).find((r) => r.id === body.id);
      if (!target) return json(res, 404, { error: "request-not-found" });
      const legacyMine = !target.ownerHash && !!target.by && typeof body.name === "string" &&
        target.by.trim().toLowerCase() === body.name.trim().toLowerCase() && !!body.name.trim();
      if (!legacyMine && (!target.ownerHash || target.ownerHash !== ownerHash)) {
        return json(res, 403, { error: "not-your-request" });
      }
      if (target.status !== "pending") {
        return json(res, 409, { error: "request-not-pending" });
      }
      await S.updateState(week, (s) => {
        s.requests = (s.requests || []).filter((r) => r.id !== body.id);
      });
      return json(res, 200, { ok: true, cancelled: body.id });
    } catch (e) {
      console.error("POST /api/request cancel failed", e);
      return json(res, 500, { error: "request-failed" });
    }
  }
  const cleaned = S.cleanRequest(body);
  if (!cleaned) return json(res, 400, { error: "bad-request" });
  try {
    const { state } = await S.readState(week);
    if (state.permissions.requests === "disabled") {
      return json(res, 403, { error: "requests-disabled" });
    }
    // Start with the submitted link(s) (if any), labelled by store —
    // a request may carry several (Steam + Meta, ... — Ben, 29 Nov
    // 2026), as `links` or the legacy single `link`.
    const links = S.normaliseLinks(cleaned.links || [], cleaned.link);
    // Resolve the other store: search Steam by the same game name, but
    // ONLY when the request carries no links at all (Ben, 29 Nov 2026).
    // If the requester supplied links but no Steam link — e.g. they
    // removed an auto-filled Steam link and kept only the Meta link —
    // that removal is deliberate, and the server must not re-add the
    // Steam link from the search result. Platform flags are untouched
    // by link removal: a ticked Steam flag stays ticked as a badge.
    // Meta can't be resolved server-side.
    const hasSteam = links.some((l) => S.storeKeyForUrl(l.url) === "steam");
    if (!hasSteam && links.length === 0) {
      try {
        const steam = await Steam.findSteamByName(cleaned.name);
        if (steam) links.push({ label: "Steam", url: steam.url });
      } catch (e) {
        // Steam unreachable — the request still saves with what it has.
        console.error("request Steam lookup failed", e);
      }
    }
    // Canonical spelling when the name already exists in voterNames
    // (any casing), so "andrew" and "Andrew" stay one voter. A blank
    // name or "anonymous" stays blank and is never added to the list.
    const byRaw = (cleaned.by || "").trim();
    const canonicalBy = !byRaw || byRaw.toLowerCase() === "anonymous"
      ? ""
      : (state.voterNames || []).find((n) => String(n).trim().toLowerCase() === byRaw.toLowerCase()) || byRaw;
    const req0 = {
      id: crypto.randomBytes(6).toString("hex"),
      ...cleaned,
      by: canonicalBy,
      links,
      status: "pending",
      createdAt: new Date().toISOString(),
      ownerHash: S.requestOwnerHash(body.deviceId),
    };
    const updated = await S.updateState(week, (s) => {
      // A custom name typed here joins voterNames, as when voting.
      if (canonicalBy) s.voterNames = S.addVoterNameIfNew(s.voterNames, canonicalBy);
      s.requests.unshift(req0);
    });
    // Notify the admin's email addresses (if any are set and email is
    // configured, and the game-request toggle is on). A failed or
    // skipped send never fails the request.
    try {
      const recipients = S.cleanEmails((state.notifications && state.notifications.emails) || []) || [];
      if (recipients.length && S.notificationEnabled(state, "gameRequest")) {
        const note = Notify.newRequestEmail(S.normaliseRequest(req0));
        await Notify.sendEmail(recipients, note.subject, note.text);
      }
    } catch (e) {
      console.error("request notification failed", e);
    }
    return json(res, 200, { ok: true, request: S.publicRequest(req0, body.deviceId), voterNames: updated.voterNames || [] });
  } catch (e) {
    console.error("POST /api/request failed", e);
    return json(res, 500, { error: "request-failed" });
  }
};
