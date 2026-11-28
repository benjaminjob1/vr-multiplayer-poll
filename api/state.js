/* GET /api/state — current week's games, live shared results, requests,
   next-week draft, permissions, and whether the Manage passcode is set.
   Query: ?deviceId=<id> includes that device's own vote as `myVote`.
   Auth (optional): Authorization: Bearer <manage token> (or ?token=).
   Permissions are enforced here, not just in the UI:
   - results "admin" + no valid admin token -> results: null, resultsHidden: true
     (games, voting-open status and requests are still returned so pages render).
   - vote "admin" -> canVote: false without a token (see /api/vote).
   - requests "disabled" -> canRequest: false (see /api/request).
   - manage "open" -> canManage: true without a token (see /api/manage).
   Results, voting and requests default to open; manage defaults to admin-only. */
"use strict";

const { json, bearerToken } = require("../lib/http");
const S = require("../lib/state");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  try {
    const week = S.nextSundayKey();
    const { state } = await S.readState(week);
    const url = new URL(req.url, "http://localhost");
    const deviceId = url.searchParams.get("deviceId");
    const token = bearerToken(req) || url.searchParams.get("token") || null;
    const isAdmin = S.verifyManageToken(token, state.manageSecret);
    const perms = state.permissions;
    const resultsVisible = perms.results === "everyone" || isAdmin;
    const myVote =
      deviceId && state.votes[deviceId]
        ? { games: state.votes[deviceId].games, attendance: state.votes[deviceId].attendance, name: state.votes[deviceId].name || "" }
        : null;
    return json(res, 200, {
      week,
      dateStr: S.sundayDateStr(week),
      poll2Question: S.poll2Question(week),
      games: state.games,
      voterNames: state.voterNames || [],
      results: resultsVisible ? S.computeResults(state) : null,
      resultsHidden: !resultsVisible,
      myVote,
      requests: state.requests.map((r) => ({
        id: r.id,
        name: r.name,
        link: r.link,
        why: r.why,
        by: r.by,
        status: r.status,
        createdAt: r.createdAt,
      })),
      nextWeekDraft: state.nextWeek.games,
      passcodeSet: !!state.passcode,
      permissions: perms,
      manageMode: perms.manage,
      canVote: perms.vote === "everyone" || isAdmin,
      canManage: perms.manage === "open" || isAdmin,
      canRequest: perms.requests === "allowed",
      isAdmin,
      votingOpen: S.isVotingOpen(week),
      deadline: new Date(S.votingDeadlineMs(week)).toISOString(),
    });
  } catch (e) {
    console.error("GET /api/state failed", e);
    return json(res, 500, { error: "state-unavailable" });
  }
};
