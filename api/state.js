/* GET /api/state — current week's games, live shared results, requests,
   next-week draft, permissions, and whether the Manage passcode is set.
   Query: ?deviceId=<id> includes that device's own vote as `myVote`.
   ?anonToken=<code> does the same for an anonymous vote retrieved
   with its voter ID (Ben, 5 Dec 2026) — the code is hashed and
   matched against stored hashes; the hash itself is never exposed.
   ?name=<name> returns that name's current vote as `namedVote`
   (Ben, 6 Dec 2026) — selecting a name that already voted pulls
   its vote back, even when it was cast from another browser, so
   the picker can show it instead of voting blind. The match is
   case-insensitive on the trimmed name, exactly like the
   one-vote-per-name rule in /api/vote, and it follows the same
   visibility rule as results: when results are admin-only and the
   caller is not the admin, `namedVote` is null, so the lookup can
   never leak what the results page itself hides.
   ?week=<YYYY-MM-DD> serves next week's state instead (current week
   by default) — that is how the early-voting page reads next week's
   draft games and early votes; any other week is rejected with
   bad-week. A next-week read seeds in memory from this week's draft
   and persists nothing until a vote is cast.
   Auth (optional): Authorization: Bearer <manage token> (or ?token=).
   Permissions are enforced here, not just in the UI:
   - results "admin" + no valid admin token -> results: null, resultsHidden: true
     (games, voting-open status and requests are still returned so pages render).
   - vote "admin" -> canVote: false without a token (see /api/vote).
   - requests "disabled" -> canRequest: false (see /api/request).
   - manage "open" -> canManage: true without a token (see /api/manage).
   Results, voting and requests default to open; manage defaults to admin-only. */
"use strict";

const { json, bearerToken } = require("../lib/http");
const S = require("../lib/state");
const EmailSubs = require("../lib/email-subs");
const Dreamport = require("../lib/dreamport");


// Email unsubscribe confirmation (Ben, 13 Dec 2026), folded into
// this function to stay within the Hobby 12-serverless-function
// limit. A bare GET never unsubscribes anyone (mail scanners
// prefetch links); the POST from the button does. The response is
// identical whether or not the subscription exists.
function unsubscribePage(res, title, bodyHtml) {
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
async function handleUnsubscribe(req, res, url) {
  const id = url.searchParams.get("id") || "";
  const token = url.searchParams.get("token") || "";
  if (req.method === "GET") {
    return unsubscribePage(
      res,
      "Stop email notifications?",
      "<p>This stops all Sunday VR poll emails to your address and removes it from the poll. Your vote stays as it is.</p>" +
        "<form method=\"POST\" action=\"/api/state?email-unsubscribe=1&id=" + encodeURIComponent(id) +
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
          if (s.adminNotificationEmail === sub.email) s.adminNotificationEmail = "";
        });
      }
    }
  } catch (e) {
    console.error("email unsubscribe failed", e);
  }
  return unsubscribePage(
    res,
    "Email notifications stopped",
    "<p>You won't get any more Sunday VR poll emails. If you vote again and leave an email address, you can choose notifications again then.</p>"
  );
}

module.exports = async function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (url.searchParams.get("email-unsubscribe")) return handleUnsubscribe(req, res, url);
  // Dreamport integration (27 Dec 2026), folded into this function
  // to stay within the Hobby 12-serverless-function limit, like
  // email unsubscribe above. See lib/dreamport.js.
  const dreamport = url.searchParams.get("dreamport");
  if (dreamport === "1" && req.method === "GET") return Dreamport.handleCatalogue(req, res);
  if (dreamport === "exchange" && req.method === "POST") return Dreamport.handleExchange(req, res);
  if (dreamport) return json(res, 405, { error: "method-not-allowed" });
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  try {
    // Which week to serve: the current week by default, or next week
    // (?week=YYYY-MM-DD) for the early-voting page. Any other week is
    // rejected — past weeks and further-ahead weeks are not served
    // here. A next-week read seeds in memory from this week's draft
    // and does not persist anything until a vote is cast.
    const week = S.resolveTargetWeek(url.searchParams.get("week"));
    if (!week) return json(res, 400, { error: "bad-week" });
    const currentWeek = S.nextSundayKey();
    // Opportunistic "next week's vote opens" emails (no server
    // cron): first current-week read after the rollover sends them,
    // once per week per subscriber. Never blocks the state read.
    if (week === currentWeek) await EmailSubs.processNextWeekOpen(week);
    const { state } = await S.readState(week);
    const deviceId = url.searchParams.get("deviceId");
    const token = bearerToken(req) || url.searchParams.get("token") || null;
    const isAdmin = S.verifyManageToken(token, state.manageSecret);
    const perms = state.permissions;
    const resultsVisible = perms.results === "everyone" || isAdmin;
    const otherEnabled = state.otherEnabled !== false;
    // "Other" is a built-in option gated by the admin toggle (Ben,
    // 29 Nov 2026): when disabled, non-admins never see it in the
    // poll options or the draft — but an unlocked admin still does,
    // so Manage can show the toggle and bring it back. The stored
    // games list itself always keeps it, pinned last.
    const visibleGames = otherEnabled || isAdmin
      ? state.games
      : state.games.filter((g) => !S.isOtherLine(g.line || ""));
    const draft = state.nextWeek.games;
    const visibleDraft = !draft
      ? null
      : otherEnabled || isAdmin
        ? draft
        : draft.filter((g) => !S.isOtherLine(g.line || ""));
    const myVote =
      deviceId && state.votes[deviceId]
        ? { games: state.votes[deviceId].games, attendance: state.votes[deviceId].attendance, name: state.votes[deviceId].name || "", otherSuggestion: state.votes[deviceId].otherSuggestion || "", dreamport: state.votes[deviceId].dreamport || [] }
        : (() => {
            // Anonymous voter ID (Ben, 5 Dec 2026): a code typed on a
            // browser with no vote of its own pulls that vote back.
            // Only the hash is compared; a vote's hash is never sent
            // to the client, and a retrieved vote is still anonymous
            // in the results (no name attached).
            const anonHash = S.hashAnonToken(url.searchParams.get("anonToken") || "");
            if (!anonHash) return null;
            const found = Object.values(state.votes || {}).find((v) => (v.anonHash || "") === anonHash);
            return found
              ? { games: found.games, attendance: found.attendance, name: found.name || "", otherSuggestion: found.otherSuggestion || "", dreamport: found.dreamport || [] }
              : null;
          })();
    // Name-vote retrieval (Ben, 6 Dec 2026): a name picked in the
    // picker pulls that name's vote back, even when it was cast from
    // another browser. Same shape as myVote. Gated on resultsVisible
    // — when results are admin-only and the caller is not the admin,
    // nothing is returned, so the lookup exposes nothing the results
    // page does not already show. (When results are public, the
    // name-to-games mapping is already visible in the results
    // themselves, so this adds no new exposure.)
    const nameQuery = S.cleanVoterName(url.searchParams.get("name") || "");
    const namedVote = (() => {
      if (!nameQuery || !resultsVisible) return null;
      const found = Object.values(state.votes || {}).find(
        (v) => (v.name || "").trim().toLowerCase() === nameQuery.toLowerCase()
      );
      return found
        ? { games: found.games, attendance: found.attendance, name: found.name || "", otherSuggestion: found.otherSuggestion || "", dreamport: found.dreamport || [] }
        : null;
    })();
    // The caller's own email preferences, only when this device or
    // anonymous code owns the vote/subscription — a name lookup must
    // never reveal anyone's email address.
    const myEmailNotifications = (() => {
      const anonHash = S.hashAnonToken(url.searchParams.get("anonToken") || "");
      const identities = new Set();
      if (deviceId) identities.add("device:" + deviceId);
      if (anonHash) identities.add("anon:" + anonHash);
      const mine = myVote && deviceId && state.votes[deviceId] ? state.votes[deviceId] : null;
      if (mine) identities.add(S.emailIdentity(mine.name, mine.anonHash, deviceId));
      const sub = S.cleanEmailSubscriptions(state.emailSubscriptions).find((x) => identities.has(x.identity));
      return sub ? { email: sub.email, prefs: sub.prefs } : null;
    })();
    return json(res, 200, {
      week,
      currentWeek,
      isNextWeek: week !== currentWeek,
      dateStr: S.sundayDateStr(week),
      poll2Question: S.poll2Question(week),
      games: visibleGames,
      voterNames: state.voterNames || [],
      // Per-voter owned games (public; deviceIds stripped, each entry
      // flagged `mine` for this device so only its owner sees Remove).
      ownedGames: S.publicOwnedGames(state.ownedGames, deviceId || ""),
      // Steam account links (public view: persona names, no deviceIds)
      // and whether the site-wide Steam API key is set — the games
      // page uses this to show the linking UI or the setup message.
      steamLinks: S.publicSteamLinks(state.steamLinks),
      steamConfigured: !!process.env.STEAM_API_KEY,
      results: resultsVisible ? S.computeResults(state) : null,
      resultsHidden: !resultsVisible,
      myVote,
      namedVote,
      myEmailNotifications,
      requests: state.requests.map((r) => ({
        id: r.id,
        name: r.name,
        link: r.link,
        links: r.links || [],
        // Platform flags (no link required) — set at request time or
        // edited in Manage before approval.
        platforms: r.platforms || [],
        why: r.why,
        by: r.by,
        status: r.status,
        createdAt: r.createdAt,
      })),
      nextWeekDraft: visibleDraft,
      passcodeSet: !!state.passcode,
      dreamportAdminLinked: !!S.cleanDreamportAdmin(state.dreamportAdmin),
      permissions: perms,
      manageMode: perms.manage,
      canVote: perms.vote === "everyone" || isAdmin,
      canManage: perms.manage === "open" || isAdmin,
      canRequest: perms.requests === "allowed",
      isAdmin,
      // Ben & NeonOtter picks order (server order wins over the
      // page's built-in default) and the Other toggle, so the games
      // page and Manage render from the shared state.
      benPicksOrder: S.cleanBenPicksOrder(state.benPicksOrder),
      otherEnabled,
      votingOpen: S.isVotingOpen(week),
      deadline: new Date(S.votingDeadlineMs(week)).toISOString(),
      // Weekly reset: end of Sunday, UK time (Monday 00:00 London).
      // A new week — fresh votes, next week's draft games — starts then.
      resetAt: new Date(S.weekResetMs(week)).toISOString(),
    });
  } catch (e) {
    console.error("GET /api/state failed", e);
    return json(res, 500, { error: "state-unavailable" });
  }
};
