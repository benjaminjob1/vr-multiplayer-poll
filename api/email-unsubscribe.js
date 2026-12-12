/* GET /api/email-unsubscribe?id=<sub id>&token=<hmac>
   Confirmation page for stopping per-voter email notifications
   (Ben, 13 Dec 2026). A bare GET never unsubscribes anyone (mail
   scanners prefetch links); the POST from the button does. The
   response is identical whether or not the subscription exists,
   so the endpoint cannot be used to enumerate subscribers. */
"use strict";

const S = require("../lib/state");
const EmailSubs = require("../lib/email-subs");

function page(res, title, bodyHtml) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
      "<title>" + title + " — Sunday VR</title></head>" +
      "<body style=\"font:16px/1.6 system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem\">" +
      "<h1>" + title + "</h1>" + bodyHtml +
      "<p><a href=\"https://vr-multiplayer-poll.vercel.app/\">Back to the Sunday VR poll</a></p>" +
      "</body></html>"
  );
}

module.exports = async function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const id = url.searchParams.get("id") || "";
  const token = url.searchParams.get("token") || "";
  if (req.method === "GET") {
    return page(
      res,
      "Stop email notifications?",
      "<p>This stops all Sunday VR poll emails to your address and removes it from the poll. Your vote stays as it is.</p>" +
        "<form method=\"POST\" action=\"/api/email-unsubscribe?id=" + encodeURIComponent(id) +
        "&token=" + encodeURIComponent(token) + "\">" +
        "<button type=\"submit\" style=\"font:inherit;padding:.6rem 1.2rem\">Yes, stop all emails</button></form>"
    );
  }
  if (req.method !== "POST") {
    res.statusCode = 405;
    return res.end("Method not allowed");
  }
  try {
    for (const week of [S.nextSundayKey(), S.nextWeekKey()]) {
      const { state } = await S.readState(week);
      const sub = S.cleanEmailSubscriptions(state.emailSubscriptions).find((x) => x.id === id);
      if (sub && EmailSubs.verifyUnsubscribeToken(state.manageSecret, sub, token)) {
        await S.updateState(week, (s) => {
          s.emailSubscriptions = S.cleanEmailSubscriptions(s.emailSubscriptions).filter((x) => x.id !== id);
        });
      }
    }
  } catch (e) {
    console.error("email unsubscribe failed", e);
  }
  return page(
    res,
    "Email notifications stopped",
    "<p>You won't get any more Sunday VR poll emails. If you vote again and leave an email address, you can choose notifications again then.</p>"
  );
};
