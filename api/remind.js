/* GET /api/remind — Saturday reminder email.
   Called by the Vercel Cron job (vercel.json: Saturdays 18:00 UTC, which
   is ~19:00 Paris in winter / ~20:00 in summer — Vercel cron is
   UTC-only, so it can't follow daylight saving). Sends one email to the
   admin's notification addresses listing next week's draft games and
   any requests still waiting for approval.
   Auth: if CRON_SECRET is set, the request must carry
   `Authorization: Bearer <CRON_SECRET>` — Vercel sends that header for
   cron runs when the env var is set. Without a secret the endpoint is
   open, but it only ever emails the admin-configured addresses, and it
   sends nothing at all unless email is configured and recipients exist.
   No WhatsApp notifications — email only. */
"use strict";

const { json } = require("../lib/http");
const S = require("../lib/state");
const Notify = require("../lib/notify");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers && req.headers.authorization;
    if (auth !== "Bearer " + secret) return json(res, 401, { error: "unauthorised" });
  }
  try {
    const week = S.nextSundayKey();
    const { state } = await S.readState(week);
    const recipients = (state.notifications && state.notifications.emails) || [];
    if (!Notify.isEmailConfigured()) return json(res, 200, { ok: false, error: "email-not-configured" });
    if (!recipients.length) return json(res, 200, { ok: false, error: "no-recipients" });
    if (!S.notificationEnabled(state, "saturdayReminder")) {
      return json(res, 200, { ok: false, error: "reminder-disabled" });
    }
    // Next week's draft, or — when no draft is set — what next week will
    // start with anyway: this week's games carried over.
    const draftGames = state.nextWeek.games || state.games;
    const pending = (state.requests || []).filter((r) => r.status === "pending");
    const note = Notify.reminderEmail(draftGames, pending, S.sundayDateStr(week));
    const result = await Notify.sendEmail(recipients, note.subject, note.text);
    if (!result.ok) return json(res, 502, { ok: false, error: result.error || "send-failed" });
    return json(res, 200, { ok: true, recipients: recipients.length, pending: pending.length });
  } catch (e) {
    console.error("GET /api/remind failed", e);
    return json(res, 500, { error: "remind-failed" });
  }
};
