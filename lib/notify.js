/* Email notifications via Resend (transactional email, free tier).
   Works from Vercel serverless: one HTTPS call, no SDK, no key in the
   repo. The key comes from the RESEND_API_KEY env var (Vercel project
   Settings → Environment Variables); RESEND_FROM optionally overrides
   the sender, otherwise the Resend onboarding sender is used — that
   only delivers to the Resend account owner's own address until a
   domain is verified (see README). No WhatsApp notifications: that
   would need Meta's WhatsApp Business API, a business number, opt-in
   per recipient and paid template messages — email is the channel. */
"use strict";

const RESEND_API = "https://api.resend.com/emails";
const FETCH_MS = 8000;
const MANAGE_URL = "https://vr-multiplayer-poll.vercel.app/manage.html";

function isEmailConfigured() {
  return !!process.env.RESEND_API_KEY;
}
function sender() {
  return process.env.RESEND_FROM || "Sunday VR <onboarding@resend.dev>";
}

// Send one email to several recipients. Returns { ok, error? } — never
// throws, so a failed send can never break the request or reminder that
// triggered it.
async function sendEmail(to, subject, text) {
  if (!isEmailConfigured()) return { ok: false, error: "email-not-configured" };
  if (!to || !to.length) return { ok: false, error: "no-recipients" };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_MS);
  try {
    const r = await fetch(RESEND_API, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: sender(), to, subject, text }),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      console.error("Resend send failed", r.status, body.slice(0, 300));
      return { ok: false, error: "send-failed" };
    }
    return { ok: true };
  } catch (e) {
    console.error("Resend send failed", e);
    return { ok: false, error: "send-failed" };
  } finally {
    clearTimeout(t);
  }
}

function storeLines(request) {
  const links =
    request.links && request.links.length
      ? request.links
      : request.link
        ? [{ label: "Store", url: request.link }]
        : [];
  if (!links.length) return ["No store link was given."];
  return ["Store links:"].concat(links.map((l) => "  - " + (l.label || "Store") + ": " + l.url));
}

// Email for a newly submitted game request.
function newRequestEmail(request) {
  const lines = [
    "A new game was requested for Sunday VR.",
    "",
    "Game: " + request.name,
    request.by ? "Suggested by: " + request.by : null,
    request.why ? "Note: " + request.why : null,
    ...storeLines(request),
    "",
    "Approve or reject it in Manage: " + MANAGE_URL,
  ].filter((x) => x !== null);
  return { subject: "Sunday VR: new game request — " + request.name, text: lines.join("\n") };
}

// Saturday reminder: next week's draft games + pending requests waiting.
function reminderEmail(draftGames, pendingRequests, dateStr) {
  const games = (draftGames || []).map((g) => "  - " + g.line);
  const pending = (pendingRequests || []).map((r) => {
    const links = (r.links && r.links.length ? r.links : r.link ? [{ url: r.link }] : [])
      .map((l) => l.url)
      .join(", ");
    return "  - " + r.name + (r.by ? " (suggested by " + r.by + ")" : "") + (links ? " — " + links : "");
  });
  const lines = [
    "Sunday VR is tomorrow, " + dateStr + ", 10:00 UK. Here is next week's draft and anything still waiting for you.",
    "",
    "Next week's draft games:",
    ...(games.length ? games : ["  (no draft yet — next week starts with this week's games)"]),
    "",
    "Requests waiting for approval (" + pending.length + "):",
    ...(pending.length ? pending : ["  None — nothing waiting."]),
    "",
    "Review them in Manage: " + MANAGE_URL,
  ];
  return {
    subject:
      "Sunday VR: next week's draft" +
      (pending.length ? " + " + pending.length + " request" + (pending.length === 1 ? "" : "s") + " waiting" : ""),
    text: lines.join("\n"),
  };
}

module.exports = {
  RESEND_API,
  MANAGE_URL,
  isEmailConfigured,
  sender,
  sendEmail,
  newRequestEmail,
  reminderEmail,
};
