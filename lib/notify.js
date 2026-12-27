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
// "2026-12-06" -> "6 December 2026", for naming the Sunday a vote
// belongs to in an email (early votes are for next Sunday, not this
// one — the week has to be visible, or the email reads as a vote for
// the closed current week).
function weekDateStr(weekKey) {
  const parts = String(weekKey || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !n)) return "";
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
function sender() {
  return process.env.RESEND_FROM || "Sunday VR <onboarding@resend.dev>";
}

// Send one email to several recipients. Returns { ok, error? } — never
// throws, so a failed send can never break the request or reminder that
// triggered it.
async function sendEmail(to, subject, text, extraHeaders) {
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
      body: JSON.stringify({ from: sender(), to, subject, text, ...(extraHeaders ? { headers: extraHeaders } : {}) }),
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

// Vote emails. `vote` is one device's vote { games, attendance, name,
// otherSuggestion }; `results` is computeResults(state) for the
// current tally.
function tallyLines(results) {
  if (!results) return [];
  // Dreamport options are separate rows with their own counts.
  return [
    ...results.games.map((g) => "  - " + g.line + ": " + g.count),
    ...(results.dreamport || []).map((d) => "  - 🌌 " + d.name + " via Dreamport: " + d.count),
  ];
}
function voteLines(who, vote, results) {
  const games = (vote.games || []).join(", ") || "(none)";
  const dreamport = (vote.dreamport || []).length
    ? "Dreamport options: " + vote.dreamport.map((d) => d.name || d.id).join(", ")
    : null;
  const suggestion = vote.otherSuggestion ? 'Other suggestion: "' + vote.otherSuggestion + '"' : null;
  const tally = tallyLines(results).join("\n");
  const att = results
    ? `  Yes ${results.attendance["Yes ✅"]}, Maybe ${results.attendance["Maybe 🤷"]}, No ${results.attendance["No ❌"]}`
    : "";
  return [
    who + " voted: " + games + " — playing: " + vote.attendance,
    dreamport,
    suggestion,
    "",
    "Current tally (" + (results ? results.voters : 0) + " voter" + (results && results.voters === 1 ? "" : "s") + "):",
    tally,
    "Playing:",
    att,
    "",
    "See the poll: https://vr-multiplayer-poll.vercel.app/",
  ].filter((x) => x !== null);
}
function newVoteEmail(vote, results, weekKey) {
  const who = vote.name && vote.name.trim() ? vote.name.trim() : "Anonymous";
  const when = weekKey ? " for Sunday " + weekDateStr(weekKey) : "";
  return {
    subject: "Sunday VR: new vote — " + who,
    text: ["A new vote came in for Sunday VR" + when + ".", "", ...voteLines(who, vote, results)].join("\n"),
  };
}
function voteChangedEmail(vote, results, weekKey) {
  const who = vote.name && vote.name.trim() ? vote.name.trim() : "Anonymous";
  const when = weekKey ? " for Sunday " + weekDateStr(weekKey) : "";
  return {
    subject: "Sunday VR: vote changed — " + who,
    text: ["A vote was changed for Sunday VR" + when + ".", "", ...voteLines(who, vote, results)].join("\n"),
  };
}
// All-votes-made: every name on the Required voters list has voted.
function allVotesEmail(requiredVoters, results, weekKey) {
  const when = weekKey ? " for Sunday " + weekDateStr(weekKey) : "";
  const lines = [
    "Everyone required has voted for Sunday VR" + when + ".",
    "",
    "Required voters who have voted:",
    ...requiredVoters.map((n) => "  - " + n),
    "",
    "Current tally (" + (results ? results.voters : 0) + " voter" + (results && results.voters === 1 ? "" : "s") + "):",
    ...tallyLines(results),
    "Playing: Yes " +
      (results ? results.attendance["Yes ✅"] : 0) +
      ", Maybe " +
      (results ? results.attendance["Maybe 🤷"] : 0) +
      ", No " +
      (results ? results.attendance["No ❌"] : 0),
    "",
    "See the poll: https://vr-multiplayer-poll.vercel.app/",
  ];
  return { subject: "Sunday VR: all votes are in", text: lines.join("\n") };
}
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


// Confirmation for the voter themselves (Ben, 13 Dec 2026): sent on
// vote cast / change when they left an email with confirmation on.
function voteConfirmationEmail(vote, results, weekKey, changed, allRequiredNow) {
  const who = vote.name && vote.name.trim() ? vote.name.trim() : "Anonymous";
  const when = weekKey ? " for Sunday " + weekDateStr(weekKey) : "";
  const lines = [
    (changed ? "Your Sunday VR vote was changed" : "Your Sunday VR vote is recorded") + when + ".",
    "",
    ...voteLines(who, vote, results),
  ];
  if (allRequiredNow) lines.push("", "All required voters have now submitted their votes.");
  lines.push("", "Change your vote any time before Sunday 12:00 UK: https://vr-multiplayer-poll.vercel.app/");
  return {
    subject: "Sunday VR: your vote " + (changed ? "was changed" : "is recorded"),
    text: lines.join("\n"),
  };
}
// Email address edited (Ben, 13 Dec 2026): confirmation to the NEW
// address when confirmation is on, so the voter knows the move worked
// and the old address stops receiving anything.
function emailChangedEmail(oldEmail, newEmail) {
  return {
    subject: "Sunday VR: your email address was updated",
    text: [
      "Your Sunday VR poll email notifications now go to " + newEmail + ".",
      "",
      "The old address (" + oldEmail + ") has been removed and will not get any more poll emails.",
      "Your notification choices stayed the same.",
      "",
      "Manage your vote and email here: https://vr-multiplayer-poll.vercel.app/",
    ].join("\n"),
  };
}
// A new week's vote has opened (after the Monday 00:00 UK rollover).
function nextWeekOpenEmail(weekKey) {
  const when = weekKey ? " for Sunday " + weekDateStr(weekKey) : "";
  return {
    subject: "Sunday VR: this week's vote is open",
    text: [
      "A new Sunday VR vote is open" + when + ".",
      "",
      "Vote here: https://vr-multiplayer-poll.vercel.app/",
      "You can also vote early for the following week: https://vr-multiplayer-poll.vercel.app/next-week.html",
      "",
      "The session starts 10:00 UK on Sunday; voting closes 12:00 UK.",
    ].join("\n"),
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
  newVoteEmail,
  voteChangedEmail,
  allVotesEmail,
  voteConfirmationEmail,
  emailChangedEmail,
  nextWeekOpenEmail,
  weekDateStr,
};
