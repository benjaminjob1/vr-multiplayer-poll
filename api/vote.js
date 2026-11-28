/* POST /api/vote { deviceId, games: [lines], attendance }
   One vote per device, changeable any time before Sunday 10:00 UK. */
"use strict";

const { json, readJsonBody } = require("../lib/http");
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
    const validLines = new Set(state.state.games.map((g) => g.line));
    const picked = [...new Set(body.games)].filter((l) => typeof l === "string" && validLines.has(l));
    if (!picked.length) return json(res, 400, { error: "pick-a-game" });
    const updated = await S.updateState(week, (s) => {
      s.votes[deviceId] = { games: picked, attendance: body.attendance, updatedAt: new Date().toISOString() };
    });
    return json(res, 200, { ok: true, week, results: S.computeResults(updated) });
  } catch (e) {
    console.error("POST /api/vote failed", e);
    return json(res, 500, { error: "vote-failed" });
  }
};
