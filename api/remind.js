/* GET /api/remind — Vercel Cron emails (vercel.json).
   Default job: Saturday reminder (Saturdays 18:00 UTC, ~19:00 Paris
   in winter / ~20:00 in summer — Vercel cron is UTC-only, so it
   can't follow daylight saving), one email to the admin addresses
   with next week's draft and pending requests.
   ?job=next-week-open (Ben, 13 Dec 2026): daily 00:05 UTC cron so
   "next week's vote opens" no longer relies on the first visit
   after the Monday 00:00 UK rollover. 00:05 UTC is 00:05 UK in
   winter and 01:05 BST in summer — just after rollover either way,
   within Hobby's once-a-day cron limit. Monday-only in London
   time, and the once-per-week marker in processNextWeekOpen makes
   repeats impossible; the opportunistic state-read call remains as
   a fallback.
   Auth: if CRON_SECRET is set, the request must carry
   `Authorization: Bearer <CRON_SECRET>` — Vercel sends that header
   for cron runs when the env var is set. The next-week-open job
   additionally requires that secret or Vercel's cron headers, and
   only ever emails opted-in subscribers once per week, so it
   cannot be used to spam. No WhatsApp notifications — email only. */
"use strict";

const { json } = require("../lib/http");
const S = require("../lib/state");
const Notify = require("../lib/notify");
const EmailSubs = require("../lib/email-subs");
const { runBlobRecovery } = require("../lib/recovery");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  const secret = process.env.CRON_SECRET;
  const auth = req.headers && req.headers.authorization;
  if (secret && auth !== "Bearer " + secret) return json(res, 401, { error: "unauthorised" });
  const url = new URL(req.url, "http://localhost");
  if (url.searchParams.get("job") === "next-week-open" ||
      url.searchParams.get("job") === "blob-recovery") {
    // Without CRON_SECRET, only accept Vercel's own cron calls.
    const fromVercelCron = !!(
      (req.headers && req.headers["x-vercel-cron-schedule"]) ||
      String((req.headers && req.headers["user-agent"]) || "").startsWith("vercel-cron/")
    );
    if (!secret && !fromVercelCron) return json(res, 401, { error: "unauthorised" });
    try {
      // One-time Blob recovery merge (27 Dec 2026 suspension): piggybacks
      // this daily cron, no-ops while Blob is suspended and after its
      // done-marker is written. A recovery failure must not block email.
      let recovery = null;
      try { recovery = await runBlobRecovery(); }
      catch (e) { console.error("blob recovery failed", e); recovery = { status: "error" }; }
      if (url.searchParams.get("job") === "blob-recovery")
        return json(res, 200, { ok: true, job: "blob-recovery", recovery });
      // Monday in London only: the daily cron no-ops Tue–Sun, and a
      // stray call on any other day sends nothing.
      if (S.londonDayOfWeek() !== 1) return json(res, 200, { ok: true, skipped: "not-monday-uk", recovery });
      const sent = await EmailSubs.processNextWeekOpen(S.nextSundayKey());
      return json(res, 200, { ok: true, job: "next-week-open", sent, recovery });
    } catch (e) {
      console.error("next-week-open cron failed", e);
      return json(res, 500, { error: "remind-failed" });
    }
  }
  try {
    const week = S.nextSundayKey();
    const { state } = await S.readState(week);
    const recipients = S.cleanEmails((state.notifications && state.notifications.emails) || []) || [];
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
