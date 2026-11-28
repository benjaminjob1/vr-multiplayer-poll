/* GET /api/state — current week's games, live shared results, requests,
   next-week draft, and whether the Manage passcode is set.
   Query: ?deviceId=<id> includes that device's own vote as `myVote`. */
"use strict";

const { json } = require("../lib/http");
const S = require("../lib/state");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  try {
    const week = S.nextSundayKey();
    const { state } = await S.readState(week);
    const url = new URL(req.url, "http://localhost");
    const deviceId = url.searchParams.get("deviceId");
    const myVote =
      deviceId && state.votes[deviceId]
        ? { games: state.votes[deviceId].games, attendance: state.votes[deviceId].attendance }
        : null;
    return json(res, 200, {
      week,
      dateStr: S.sundayDateStr(week),
      poll2Question: S.poll2Question(week),
      games: state.games,
      results: S.computeResults(state),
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
      manageMode: state.manageMode,
      votingOpen: S.isVotingOpen(week),
      deadline: new Date(S.votingDeadlineMs(week)).toISOString(),
    });
  } catch (e) {
    console.error("GET /api/state failed", e);
    return json(res, 500, { error: "state-unavailable" });
  }
};
