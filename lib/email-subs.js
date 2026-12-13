/* Per-voter email notifications (Ben, 13 Dec 2026): sending to
   subscribers who left an email address with their vote.
   Every subscriber email is sent individually (addresses are never
   exposed to each other) and carries an unsubscribe link. The token
   is an HMAC of the subscription id under the state's manage secret,
   so no raw token is stored; the link opens a confirmation page
   (api/state.js, folded in to stay within the Hobby 12-function limit) rather than unsubscribing on a bare GET,
   so mail-scanner prefetching cannot unsubscribe anyone. */
"use strict";

const crypto = require("node:crypto");
const Notify = require("./notify");
const S = require("./state");

const SITE_URL = "https://vr-multiplayer-poll.vercel.app/";
const MAX_SENDS_PER_HOUR = 20;

function unsubscribeToken(secret, subId) {
  if (!secret || !subId) return "";
  return crypto.createHmac("sha256", secret).update("email-unsub:" + subId).digest("hex").slice(0, 32);
}
function unsubscribeUrl(secret, sub) {
  const token = unsubscribeToken(secret, sub && sub.id);
  if (!token) return SITE_URL;
  return SITE_URL + "api/state?email-unsubscribe=1&id=" + encodeURIComponent(sub.id) + "&token=" + token;
}
function verifyUnsubscribeToken(secret, sub, token) {
  const expected = unsubscribeToken(secret, sub && sub.id);
  if (!expected || typeof token !== "string" || token.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}
function rateLimited(sub, nowMs) {
  const cutoff = (nowMs || Date.now()) - 3600 * 1000;
  return (sub.sentAt || []).filter((t) => t > cutoff).length >= MAX_SENDS_PER_HOUR;
}
// Send one subscriber email with the unsubscribe footer. Returns
// true when a send was attempted (and should be recorded in sentAt).
async function sendToSubscriber(state, sub, subject, text) {
  if (!sub || !S.isValidEmail(sub.email)) return false;
  if (rateLimited(sub)) return false;
  const url = unsubscribeUrl(state.manageSecret, sub);
  const body =
    text +
    "\n\n—\nYou're getting this because you asked for email notifications on the Sunday VR poll. " +
    "Stop all of them here: " +
    url +
    "\nDeleting your vote also removes your email address and preferences.";
  await Notify.sendEmail([sub.email], subject, body, { "List-Unsubscribe": "<" + url + ">" });
  return true;
}
// Record send timestamps / once-per-week markers after sending.
async function recordSends(week, sentIds, marker) {
  if (!sentIds.length && !marker) return null;
  const now = Date.now();
  const updated = await S.updateState(week, (s) => {
    s.emailSubscriptions = S.cleanEmailSubscriptions(s.emailSubscriptions).map((sub) => {
      let next = sub;
      if (sentIds.includes(sub.id)) next = { ...next, sentAt: [...(next.sentAt || []), now].slice(-30) };
      if (marker && marker.ids.includes(sub.id)) next = { ...next, [marker.field]: marker.week };
      return next;
    });
  });
  await S.syncEmailSubscriptionsToOtherWeek(week, updated.emailSubscriptions);
  return updated;
}
/* "Next week's vote opens": a daily Vercel Cron (00:05 UTC, see
   vercel.json + api/remind.js) fires this just after the Monday
   00:00 UK rollover; the opportunistic call on state read / vote
   remains as a fallback if the cron is ever missed. A subscription
   only becomes due in a
   week after the one it was created in, and lastOpenWeek makes it
   once per week however many requests arrive. Markers are claimed
   in the state write before sending, so concurrent requests cannot
   double-send. Best effort: if nobody visits after the rollover,
   the email goes out on the first visit that week. */
async function processNextWeekOpen(week) {
  try {
    if (week !== S.nextSundayKey()) return 0;
    const { state } = await S.readState(week);
    const due = S.cleanEmailSubscriptions(state.emailSubscriptions).filter(
      (sub) => sub.prefs.nextWeekOpen && sub.subscribedWeek && sub.subscribedWeek < week && sub.lastOpenWeek !== week
    );
    if (!due.length) return 0;
    const claimed = await S.updateState(week, (s) => {
      s.emailSubscriptions = S.cleanEmailSubscriptions(s.emailSubscriptions).map((sub) =>
        due.some((d) => d.id === sub.id) ? { ...sub, lastOpenWeek: week } : sub
      );
    });
    const note = Notify.nextWeekOpenEmail(week);
    const sentIds = [];
    for (const sub of due) {
      if (await sendToSubscriber(claimed, sub, note.subject, note.text)) sentIds.push(sub.id);
    }
    await recordSends(week, sentIds, null);
    await S.syncEmailSubscriptionsToOtherWeek(week, claimed.emailSubscriptions);
    return sentIds.length;
  } catch (e) {
    console.error("next-week-open email failed", e);
    return 0;
  }
}

module.exports = {
  SITE_URL,
  MAX_SENDS_PER_HOUR,
  unsubscribeToken,
  unsubscribeUrl,
  verifyUnsubscribeToken,
  rateLimited,
  sendToSubscriber,
  recordSends,
  processNextWeekOpen,
};
