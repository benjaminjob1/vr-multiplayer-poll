/* POST /api/language-request { language, note?, contact?, website? }
   "Request a language" from the language selector. Stores the request
   in shared state (languageRequests, capped, carried across weeks,
   never exposed in the public state response) and emails the site's
   notification recipients via Resend (lib/notify.js) with a
   ready-to-paste prompt for adding the language. Honeypot field
   `website` must be empty; length caps; best-effort per-IP rate limit
   (serverless instances are ephemeral, so this is a speed bump, with
   the stored-list cap as the hard bound). */
"use strict";

const { json, readJsonBody } = require("../lib/http");
const S = require("../lib/state");
const Notify = require("../lib/notify");

const hits = new Map(); // ip -> [timestamps]
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 3;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });
  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return json(res, 400, { error: "bad-json" });
  }
  if (body.website) return json(res, 200, { ok: true }); // honeypot: silently drop
  const language = String(body.language || "").trim().slice(0, 60);
  const note = String(body.note || "").trim().slice(0, 500);
  const contact = String(body.contact || "").trim().slice(0, 120);
  if (!language) return json(res, 400, { error: "language-required" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (rateLimited(ip)) return json(res, 429, { error: "too-many-requests" });
  const entry = { language, note, contact, createdAt: new Date().toISOString() };
  try {
    const week = S.nextSundayKey();
    const { state } = await S.readState(week);
    await S.updateState(week, (s) => {
      s.languageRequests = [entry].concat(s.languageRequests || []).slice(0, 50);
    });
    let emailed = false;
    try {
      const recipients = (state.notifications && state.notifications.emails) || [];
      if (recipients.length && Notify.isEmailConfigured()) {
        const text = [
          "Someone requested a new language for the Sunday VR poll site.",
          "",
          "Language: " + language,
          note ? "Note: " + note : null,
          contact ? "Contact: " + contact : null,
          "",
          "Ready-to-paste prompt for Muse:",
          "",
          "Add " + language + " to the VR poll site translations (vr-multiplayer-poll), same as the existing languages, keep the AI-translation accuracy disclaimer, ship live and verify.",
          "",
          "The request is also stored in Manage state (languageRequests).",
        ].filter((x) => x !== null).join("\n");
        const r = await Notify.sendEmail(recipients, "Sunday VR: language request — " + language, text);
        emailed = !!r.ok;
      }
    } catch (e) {
      console.error("language request email failed", e);
    }
    return json(res, 200, { ok: true, emailed });
  } catch (e) {
    console.error("POST /api/language-request failed", e);
    return json(res, 500, { error: "request-failed" });
  }
};
