/* POST /api/request { name, link?, why?, by? }
   Anyone can suggest a game for a future Sunday — unless game requests
   are disabled (permissions.requests === "disabled"), in which case new
   requests are rejected with 403 requests-disabled. Existing requests
   stay visible either way. It starts as "pending"; Ben approves or
   declines it from the Manage page. */
"use strict";

const crypto = require("node:crypto");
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
  const cleaned = S.cleanRequest(body);
  if (!cleaned) return json(res, 400, { error: "bad-request" });
  const week = S.nextSundayKey();
  try {
    const { state } = await S.readState(week);
    if (state.permissions.requests === "disabled") {
      return json(res, 403, { error: "requests-disabled" });
    }
    const req0 = {
      id: crypto.randomBytes(6).toString("hex"),
      ...cleaned,
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    await S.updateState(week, (s) => {
      s.requests.unshift(req0);
    });
    return json(res, 200, { ok: true, request: req0 });
  } catch (e) {
    console.error("POST /api/request failed", e);
    return json(res, 500, { error: "request-failed" });
  }
};
