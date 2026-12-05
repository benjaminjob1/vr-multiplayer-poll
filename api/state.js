/* GET /api/state — current week's games, live shared results, requests,
   next-week draft, permissions, and whether the Manage passcode is set.
   Query: ?deviceId=<id> includes that device's own vote as `myVote`.
   ?anonToken=<code> does the same for an anonymous vote retrieved
   with its voter ID (Ben, 5 Dec 2026) — the code is hashed and
   matched against stored hashes; the hash itself is never exposed.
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

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "method-not-allowed" });
  try {
    const url = new URL(req.url, "http://localhost");
    // Which week to serve: the current week by default, or next week
    // (?week=YYYY-MM-DD) for the early-voting page. Any other week is
    // rejected — past weeks and further-ahead weeks are not served
    // here. A next-week read seeds in memory from this week's draft
    // and does not persist anything until a vote is cast.
    const week = S.resolveTargetWeek(url.searchParams.get("week"));
    if (!week) return json(res, 400, { error: "bad-week" });
    const currentWeek = S.nextSundayKey();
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
        ? { games: state.votes[deviceId].games, attendance: state.votes[deviceId].attendance, name: state.votes[deviceId].name || "", otherSuggestion: state.votes[deviceId].otherSuggestion || "" }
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
              ? { games: found.games, attendance: found.attendance, name: found.name || "", otherSuggestion: found.otherSuggestion || "" }
              : null;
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
