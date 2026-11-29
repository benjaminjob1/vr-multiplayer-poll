/* POST /api/vote { deviceId, games: [lines], attendance, name?, token? }
   One vote per device, changeable any time before Sunday 10:00 UK.
   `name` is optional — a voter can attach their name (picked from the
   shared voterNames list, or typed freely), or vote anonymously by
   leaving it out. The name is stored with the vote and travels with a
   changed vote; votes cast without a name stay anonymous. Only names
   the voter chose are ever shown in results.
   When voting is admin-only (permissions.vote === "admin"), a valid
   admin token is required — otherwise 401. The Sunday 10:00 UK deadline
   still applies in both cases. Results in the reply are hidden the same
   way as in /api/state when results are admin-only and the caller is
   not the admin. */
"use strict";

const { json, readJsonBody, bearerToken } = require("../lib/http");
const S = require("../lib/state");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });
  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return json(res, 400, { error: "bad-json" });
  }
  const week = S.nextSundayKey();
  if (!S.isVotingOpen(week)) {
    return json(res, 403, { error: "voting-closed", week });
  }
  const deviceId = S.cleanDeviceId(body.deviceId);
  if (!deviceId) return json(res, 400, { error: "bad-device" });
  if (!Array.isArray(body.games) || body.games.length < 1) {
    return json(res, 400, { error: "pick-a-game" });
  }
  if (!S.ATTENDANCE.includes(body.attendance)) {
    return json(res, 400, { error: "bad-attendance" });
  }
  try {
    const state = await S.readState(week);
    const token = (body && body.token) || bearerToken(req);
    const isAdmin = S.verifyManageToken(token, state.state.manageSecret);
    if (state.state.permissions.vote === "admin" && !isAdmin) {
      return json(res, 401, { error: "unauthorised" });
    }
    const validLines = new Set(state.state.games.map((g) => g.line));
    const picked = [...new Set(body.games)].filter((l) => typeof l === "string" && validLines.has(l));
    if (!picked.length) return json(res, 400, { error: "pick-a-game" });
    const name = S.cleanVoterName(body.name) || "";
    const prevVote = state.state.votes[deviceId] || null;
    const sameGames =
      prevVote &&
      prevVote.games.length === picked.length &&
      picked.every((l) => prevVote.games.includes(l));
    const isChanged =
      !!prevVote && !(sameGames && prevVote.attendance === body.attendance && (prevVote.name || "") === name);
    const wasAllNotified = state.state.allVotesNotified === true;
    const updated = await S.updateState(week, (s) => {
      s.votes[deviceId] = { games: picked, attendance: body.attendance, name, updatedAt: new Date().toISOString() };
      // All-votes-made is stamped here, in the same write as the vote,
      // so it can only fire once per week: the flag is per-week state.
      // It clears again if the set stops being complete (e.g. the
      // Required voters list was edited, or a voter changed their name
      // away from a required name), so the next completing vote fires.
      if (S.allVotesComplete(s)) s.allVotesNotified = true;
      else if (s.allVotesNotified) s.allVotesNotified = false;
    });
    // Email notifications (never block the vote on a send failure).
    // New vote vs changed vote are separate toggles; all-votes-made
    // fires only on the vote that completes the Required voters list.
    try {
      const recipients = (updated.notifications && updated.notifications.emails) || [];
      if (recipients.length) {
        const results = S.computeResults(updated);
        const myVote = { games: picked, attendance: body.attendance, name };
        if (!prevVote && S.notificationEnabled(updated, "newVote")) {
          const note = Notify.newVoteEmail(myVote, results);
          await Notify.sendEmail(recipients, note.subject, note.text);
        } else if (isChanged && S.notificationEnabled(updated, "voteChanged")) {
          const note = Notify.voteChangedEmail(myVote, results);
          await Notify.sendEmail(recipients, note.subject, note.text);
        }
        if (
          updated.allVotesNotified &&
          !wasAllNotified &&
          S.notificationEnabled(updated, "allVotes")
        ) {
          const note = Notify.allVotesEmail(updated.requiredVoters || [], results);
          await Notify.sendEmail(recipients, note.subject, note.text);
        }
      }
    } catch (e) {
      console.error("vote notification failed", e);
    }
    const resultsVisible = updated.permissions.results === "everyone" || isAdmin;
    return json(res, 200, {
      ok: true,
      week,
      results: resultsVisible ? S.computeResults(updated) : null,
      resultsHidden: !resultsVisible,
      myVote: { games: picked, attendance: body.attendance, name },
    });
  } catch (e) {
    console.error("POST /api/vote failed", e);
    return json(res, 500, { error: "vote-failed" });
  }
};
