/* POST /api/vote { deviceId, games: [lines], attendance, name?, token?,
     otherSuggestion?, requestOther?, week?, anonToken?, dreamport? }
   `dreamport` is an optional list of { line, id, name } picks: each
   is a separate voting option to play that game inside Somnium
   Space via Dreamport (27 Dec 2026), distinct from the normal
   option for the same game and counted separately. A vote may
   consist of Dreamport picks alone (games may be empty then).
   A client that sends no dreamport field at all (the next-week page,
   an older cached page) keeps the previous vote's picks; sending an
   empty list clears them. No Dreamport
   account token is ever sent here or stored.
   One vote per device, changeable any time before Sunday 12:00 UK —
   and one vote per name when a name is given (Ben, 5 Dec 2026): a
   named vote from a new device adopts and replaces any earlier vote
   under that same name, so the same person can never count twice.
   Anonymous votes get the same treatment through a voter ID (Ben,
   5 Dec 2026): a vote cast anonymously with `anonToken` adopts the
   vote whose stored hash matches, and a first anonymous vote is
   issued a fresh `anonToken` in the reply (only its SHA-256 hash is
   stored — see lib/state.js). The token keeps working across
   browsers; a wrong token adopts nothing and the vote is a new one.
   `week` is the Sunday key the vote belongs to: the current week by
   default, or next week's key for early voting from the separate
   next-week page (Ben, 29 Nov 2026). Any other week is rejected.
   Early votes live in next week's own state blob, seeded from this
   week's draft, so when the reset rolls over they are already there
   as that week's votes. Notifications follow that week's toggles,
   and "all votes made" is per-week state, so it can only fire once
   for that week — an early completing vote fires it, and the
   rollover does not fire it again.
   `name` is optional — a voter can attach their name (picked from the
   shared voterNames list, or typed freely), or vote anonymously by
   leaving it out. The name is stored with the vote and travels with a
   changed vote; votes cast without a name stay anonymous. Only names
   the voter chose are ever shown in results.
   `otherSuggestion` is the free-text suggestion typed for the "Other"
   option (Ben, 29 Nov 2026): stored with the vote, shown in the shared
   results under "Other" (with the voter's name when named, anonymous
   otherwise), and dropped if Other is un-picked. `requestOther: true`
   also files it as a game request for next week's poll through the
   same flow as /api/request (same name handling, same email) — but
   only when no pending/approved request for that game already exists
   and it isn't already one of this week's poll games.
   POST /api/vote { action: "delete", deviceId, name?, anonToken?, week? }
   deletes the caller's own vote (Ben, 12 Dec 2026). Ownership is the
   same credential the vote flow itself uses: the device id that cast
   it, the anonymous voter ID code, or the name on a named vote
   (knowing a name already lets a voter adopt/replace that vote).
   Only the one matching vote is removed. The same deadline and
   admin-only-voting rules as casting apply.
   When voting is admin-only (permissions.vote === "admin"), a valid
   admin token is required — otherwise 401. The Sunday 12:00 UK deadline
   still applies in both cases. Results in the reply are hidden the same
   way as in /api/state when results are admin-only and the caller is
   not the admin. */
"use strict";

const crypto = require("node:crypto");
const { json, readJsonBody, bearerToken } = require("../lib/http");
const Notify = require("../lib/notify");
const EmailSubs = require("../lib/email-subs");
const S = require("../lib/state");
const { trackEmailRemovals } = require("../lib/tombstones");
const Steam = require("../lib/steam");

// Plain name for dedupe: strip emoji / parentheticals, lower-case.
// "Walkabout Mini Golf" and "walkabout mini golf (VR)" count as one.
function plainGameName(line) {
  return String(line || "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });
  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return json(res, 400, { error: "bad-json" });
  }
  const week = S.resolveTargetWeek(body.week);
  if (!week) {
    return json(res, 400, { error: "bad-week" });
  }
  const deviceId = S.cleanDeviceId(body.deviceId);
  if (!deviceId) return json(res, 400, { error: "bad-device" });
  /* Edit my email (Ben, 13 Dec 2026): anyone who left an email can
     change it without re-voting, even after voting closes. Ownership
     is the same credential as delete: the name on a named vote, the
     anonymous voter ID, or this device. Preferences move to the new
     address, the old address is removed everywhere it was the
     voter's (subscription, admin pointer, admin alert list), and a
     confirmation goes to the new address when confirmation is on.
     An empty email removes the subscription. */
  if (body.action === "update-email") {
    try {
      const emailSection = body.emailNotifications && typeof body.emailNotifications === "object" ? body.emailNotifications : {};
      if (typeof emailSection.website === "string" && emailSection.website.trim()) {
        return json(res, 200, { ok: true, week, myEmailNotifications: null });
      }
      const newEmail = typeof emailSection.email === "string" ? emailSection.email.trim().toLowerCase() : "";
      if (newEmail && !S.isValidEmail(newEmail)) return json(res, 400, { error: "bad-email" });
      const { state } = await S.readState(week);
      const name = S.cleanVoterName(body.name) || "";
      const nameKey = name ? name.trim().toLowerCase() : "";
      const anonHash = S.hashAnonToken(typeof body.anonToken === "string" ? body.anonToken : "");
      const entries = Object.entries(state.votes || {});
      let target = null;
      if (nameKey) target = entries.find(([, v]) => (v.name || "").trim().toLowerCase() === nameKey) || null;
      if (!target && anonHash) target = entries.find(([, v]) => (v.anonHash || "") === anonHash) || null;
      if (!target && state.votes[deviceId]) target = [deviceId, state.votes[deviceId]];
      const identity = target
        ? S.emailIdentity(target[1].name, target[1].anonHash, target[0])
        : S.emailIdentity(name, anonHash, deviceId);
      const subs = S.cleanEmailSubscriptions(state.emailSubscriptions);
      const existing = subs.find((x) => x.identity === identity || x.identity === "device:" + deviceId) || null;
      const prefs = emailSection.prefs ? S.cleanEmailPrefs(emailSection.prefs)
        : existing ? existing.prefs : S.cleanEmailPrefs({});
      if (newEmail) {
        const clash = subs.find((x) => x.email === newEmail && (!existing || x.email !== existing.email));
        if (clash) return json(res, 409, { error: "email-in-use" });
      }
      const oldEmail = existing ? existing.email : "";
      const ipRaw = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      const ipHash = ipRaw ? crypto.createHash("sha256").update(ipRaw).digest("hex") : "";
      const rateLimited = ipHash &&
        S.cleanEmailSendLog(state.emailSendLog).filter((r) => r.ipHash === ipHash).length >= 30;
      const updated = await S.updateState(week, trackEmailRemovals((s) => {
        S.ensureManageSecret(s);
        if (!newEmail) {
          if (existing) s.emailSubscriptions = S.removeEmailSubscription(s.emailSubscriptions, "", oldEmail);
          if (oldEmail && s.adminNotificationEmail === oldEmail) s.adminNotificationEmail = "";
          return;
        }
        if (existing && oldEmail !== newEmail) {
          s.emailSubscriptions = S.renameEmailSubscription(s.emailSubscriptions, oldEmail, newEmail, prefs).subscriptions;
        } else {
          const nowIso = new Date().toISOString();
          s.emailSubscriptions = S.upsertEmailSubscription(s.emailSubscriptions, {
            id: crypto.randomBytes(8).toString("hex"),
            identity: existing ? existing.identity : identity,
            email: newEmail, prefs, subscribedWeek: week, createdAt: nowIso, updatedAt: nowIso,
          }).subscriptions;
        }
        if (oldEmail && oldEmail !== newEmail) {
          if (s.adminNotificationEmail === oldEmail) s.adminNotificationEmail = newEmail;
          const n = S.normaliseNotificationSettings(s.notifications);
          n.emails = S.replaceEmailInList(n.emails, oldEmail, newEmail);
          s.notifications = n;
        }
        if (ipHash) s.emailSendLog = [...S.cleanEmailSendLog(s.emailSendLog), { ipHash, at: Date.now() }].slice(-200);
      }));
      await S.syncEmailSubscriptionsToOtherWeek(week, updated.emailSubscriptions);
      try {
        const other = week === S.nextSundayKey() ? S.nextWeekKey() : S.nextSundayKey();
        await S.updateState(other, (s2) => {
          if (oldEmail && s2.adminNotificationEmail === oldEmail) s2.adminNotificationEmail = newEmail;
          if (oldEmail && newEmail && oldEmail !== newEmail) {
            const n = S.normaliseNotificationSettings(s2.notifications);
            n.emails = S.replaceEmailInList(n.emails, oldEmail, newEmail);
            s2.notifications = n;
          }
        });
      } catch (e) { console.error("email edit other-week sync failed", e); }
      let confirmationSent = false;
      const mySub = S.cleanEmailSubscriptions(updated.emailSubscriptions).find((x) => x.email === newEmail) || null;
      if (mySub && prefs.confirm && !rateLimited && oldEmail !== newEmail) {
        try {
          const note = oldEmail
            ? Notify.emailChangedEmail(oldEmail, newEmail)
            : target
              ? Notify.voteConfirmationEmail(
                  { games: target[1].games, attendance: target[1].attendance, name: target[1].name || "", otherSuggestion: target[1].otherSuggestion || "" },
                  S.computeResults(updated), week, true, false)
              : Notify.emailChangedEmail("(none)", newEmail);
          if (await EmailSubs.sendToSubscriber(updated, mySub, note.subject, note.text)) {
            confirmationSent = true;
            await EmailSubs.recordSends(week, [mySub.id], null);
          }
        } catch (e) { console.error("email edit confirmation failed", e); }
      }
      return json(res, 200, {
        ok: true, week, confirmationSent,
        myEmailNotifications: newEmail ? { email: newEmail, prefs } : null,
      });
    } catch (e) {
      console.error("POST /api/vote update-email failed", e);
      return json(res, 500, { error: "email-update-failed" });
    }
  }
  if (!S.isVotingOpen(week)) {
    return json(res, 403, { error: "voting-closed", week });
  }
  // Delete my vote (Ben, 12 Dec 2026): handled before the cast-vote
  // field checks — a delete carries no games/attendance.
  if (body.action === "delete") {
    try {
      const state = await S.readState(week);
      const token = (body && body.token) || bearerToken(req);
      const isAdmin = S.verifyManageToken(token, state.state.manageSecret);
      if (state.state.permissions.vote === "admin" && !isAdmin) {
        return json(res, 401, { error: "unauthorised" });
      }
      const name = S.cleanVoterName(body.name) || "";
      const nameKey = name ? name.trim().toLowerCase() : "";
      const anonHash = S.hashAnonToken(typeof body.anonToken === "string" ? body.anonToken : "");
      const entries = Object.entries(state.state.votes || {});
      // Exactly one vote is deleted: the named vote when a name is
      // given and matches, else the anonymous vote the code belongs
      // to, else this device's own vote. A name/code that matches
      // nothing deletes nothing — it never falls through to a
      // different vote than the one identified.
      let target = null;
      if (nameKey) target = entries.find(([, v]) => (v.name || "").trim().toLowerCase() === nameKey) || null;
      if (!target && anonHash) target = entries.find(([, v]) => (v.anonHash || "") === anonHash) || null;
      if (!target && !nameKey && !anonHash) {
        target = state.state.votes[deviceId] ? [deviceId, state.state.votes[deviceId]] : null;
      }
      // A device vote identified by name/code must still be that
      // vote: if the name matched a vote, that is the target even
      // when this device also holds a different one.
      if (!target) return json(res, 404, { error: "vote-not-found" });
      const targetId = target[0];
      const deletedName = target[1].name || "";
      const deletedIdentity = S.emailIdentity(deletedName, target[1].anonHash, targetId);
      const updated = await S.updateState(week, trackEmailRemovals((s2) => {
        delete s2.votes[targetId];
        s2.allVotesNotified = S.allVotesComplete(s2);
        // Deleting the vote removes its email subscription too.
        s2.emailSubscriptions = S.removeEmailSubscription(s2.emailSubscriptions, deletedIdentity, "");
        s2.emailSubscriptions = S.removeEmailSubscription(s2.emailSubscriptions, "device:" + targetId, "");
      }));
      await S.syncEmailSubscriptionsToOtherWeek(week, updated.emailSubscriptions);
      const resultsVisible = updated.permissions.results === "everyone" || isAdmin;
      return json(res, 200, {
        ok: true,
        deleted: true,
        week,
        deletedName,
        results: resultsVisible ? S.computeResults(updated) : null,
        resultsHidden: !resultsVisible,
        voterNames: updated.voterNames || [],
      });
    } catch (e) {
      console.error("POST /api/vote delete failed", e);
      return json(res, 500, { error: "vote-delete-failed" });
    }
  }
  if (!Array.isArray(body.games)) {
    return json(res, 400, { error: "pick-a-game" });
  }
  if (!S.ATTENDANCE.includes(body.attendance)) {
    return json(res, 400, { error: "bad-attendance" });
  }
  try {
    const state = await S.readState(week);
    const token = (body && body.token) || bearerToken(req);
    const isAdmin = S.verifyManageToken(token, state.state.manageSecret);
    if (state.state.permissions.vote === "admin" && !isAdmin) {
      return json(res, 401, { error: "unauthorised" });
    }
    const validLines = new Set(state.state.games.map((g) => g.line));
    // A client holding cached pre-rename state may still send the old
    // "Other (comment below)" line — normalise it before matching.
    const picked = [...new Set(body.games)]
      .filter((l) => typeof l === "string")
      .map((l) => S.normaliseOtherLine(l))
      .filter((l) => validLines.has(l));
    // No normal game picked is fine only when the vote carries
    // Dreamport picks instead (separate options); that is checked
    // below once the picks are cleaned.
    // "Other" is admin-gated (Ben, 29 Nov 2026): when the toggle is
    // off, a vote that includes it is refused — the option is hidden
    // from the poll, so a stale client must not be able to vote it.
    if (state.state.otherEnabled === false && picked.some((l) => S.isOtherLine(l))) {
      return json(res, 400, { error: "other-disabled" });
    }
    const name = S.cleanVoterName(body.name) || "";
    // Anonymous voter ID (Ben, 5 Dec 2026): a code the voter saved
    // from an earlier anonymous vote. Only its hash is ever compared
    // or stored — the raw code never reaches the state blob.
    const anonHash = S.hashAnonToken(typeof body.anonToken === "string" ? body.anonToken : "");
    // The suggestion only counts when Other is actually picked.
    const otherSuggestion = picked.some((l) => S.isOtherLine(l))
      ? S.cleanOtherSuggestion(body.otherSuggestion)
      : "";
    const requestOther = body.requestOther === true && !!otherSuggestion;
    const prevVote = state.state.votes[deviceId] || null;
    // Named votes are one per name (Ben, 5 Dec 2026): a vote cast with
    // a name adopts any earlier vote under that same name from another
    // device, so voting as "Benjamin Job" from a second browser updates
    // the one named vote instead of counting twice. Anonymous votes stay
    // one per device. The match is case-insensitive on the trimmed name.
    const nameKey = name ? name.trim().toLowerCase() : "";
    const namedPrevVote = nameKey
      ? Object.entries(state.state.votes || {}).find(
          ([id, v]) => id !== deviceId && (v.name || "").trim().toLowerCase() === nameKey
        )
      : null;
    const adoptedPrev = namedPrevVote ? namedPrevVote[1] : null;
    // Anonymous adoption, same pattern as named adoption (Ben,
    // 5 Dec 2026): a vote sent with a saved voter ID takes over the
    // anonymous vote carrying that ID's hash, from any device. A
    // token also lets an anonymous vote become a named one — the
    // adopted vote is replaced by the named vote and its hash is
    // dropped with it (named votes are identified by name instead).
    // A wrong token matches nothing and adopts nothing.
    const anonPrevVote = anonHash
      ? Object.entries(state.state.votes || {}).find(
          ([id, v]) => id !== deviceId && (v.anonHash || "") === anonHash
        )
      : null;
    const anonAdoptedPrev = anonPrevVote ? anonPrevVote[1] : null;
    const effectivePrev = prevVote || adoptedPrev || anonAdoptedPrev;
    // The hash this vote will carry: named votes carry none; an
    // anonymous vote keeps the hash of the vote it replaces (so a
    // saved code keeps working), and a first anonymous vote — or one
    // replacing a vote that never had a code — is issued a fresh
    // code, returned once in the reply below.
    const keptAnonHash = !name && effectivePrev ? S.cleanAnonHash(effectivePrev.anonHash) : "";
    const newAnonToken = !name && !keptAnonHash ? S.makeAnonToken() : null;
    const storedAnonHash = name ? "" : keptAnonHash || (newAnonToken ? S.hashAnonToken(newAnonToken) : "");
    // Dreamport picks for this vote (27 Dec 2026): separate
    // options, independent of the normal lines picked. No
    // dreamport field at all keeps the previous vote's picks
    // (next-week page and older cached pages send none); an
    // explicit list, even an empty one, replaces them.
    const dreamport = Array.isArray(body.dreamport)
      ? S.cleanDreamportPicks(body.dreamport)
      : effectivePrev
        ? S.cleanDreamportPicks(effectivePrev.dreamport)
        : [];
    if (!picked.length && !dreamport.length) {
      return json(res, 400, { error: "pick-a-game" });
    }
    const sameGames =
      effectivePrev &&
      effectivePrev.games.length === picked.length &&
      picked.every((l) => effectivePrev.games.includes(l));
    const prevDreamport = effectivePrev
      ? S.cleanDreamportPicks(effectivePrev.dreamport)
      : [];
    const isChanged =
      !!effectivePrev &&
      !(sameGames && effectivePrev.attendance === body.attendance && (effectivePrev.name || "") === name &&
        S.cleanOtherSuggestion(effectivePrev.otherSuggestion) === otherSuggestion &&
        JSON.stringify(prevDreamport) === JSON.stringify(dreamport));
    const wasAllNotified = state.state.allVotesNotified === true;
    const wasInVoterNames = (state.state.voterNames || []).some(
      (n) => String(n).trim().toLowerCase() === name.toLowerCase()
    );
    /* Per-voter email notifications (Ben, 13 Dec 2026). Optional
       email + preferences from the vote form. Only confirmation
       defaults on (when an email is given); the rest are explicit
       opt-ins. A filled honeypot silently ignores the email section
       (the vote itself still counts). An invalid email is refused
       so the voter can fix it, rather than silently dropping it.
       No field at all (older client) leaves any subscription as is;
       an empty email removes it. */
    const emailSection = body.emailNotifications && typeof body.emailNotifications === "object" ? body.emailNotifications : null;
    const honeypot = !!(emailSection && typeof emailSection.website === "string" && emailSection.website.trim());
    let voterEmail = "";
    let voterPrefs = null;
    if (emailSection && !honeypot) {
      voterEmail = typeof emailSection.email === "string" ? emailSection.email.trim().toLowerCase() : "";
      if (voterEmail && !S.isValidEmail(voterEmail)) {
        return json(res, 400, { error: "bad-email" });
      }
      voterPrefs = S.cleanEmailPrefs(emailSection.prefs);
    }
    const voterIdentity = S.emailIdentity(name, storedAnonHash, deviceId);
    const prevSub = S.cleanEmailSubscriptions(state.state.emailSubscriptions).find(
      (x) => x.identity === voterIdentity || (voterEmail && x.email === voterEmail)
    ) || null;
    const emailPrefsChanged =
      !!emailSection && !honeypot &&
      (!prevSub
        ? !!voterEmail
        : prevSub.email !== voterEmail || JSON.stringify(prevSub.prefs) !== JSON.stringify(voterPrefs));
    // Confirmation rate limit per IP (hashed, never stored raw):
    // a flood of votes naming other people's addresses is capped.
    const ipRaw = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const ipHash = ipRaw ? crypto.createHash("sha256").update(ipRaw).digest("hex") : "";
    const ipSendCount = ipHash
      ? S.cleanEmailSendLog(state.state.emailSendLog).filter((r) => r.ipHash === ipHash).length
      : 0;
    const confirmationRateLimited = ipSendCount >= 30;
    const updated = await S.updateState(week, trackEmailRemovals((s) => {
      // One named vote per name: drop any earlier vote under this name
      // from another device, in the same write (computed from the fresh
      // state inside the callback, so a retried write still sweeps).
      if (nameKey) {
        for (const id of Object.keys(s.votes || {})) {
          if (id !== deviceId && (s.votes[id].name || "").trim().toLowerCase() === nameKey) {
            delete s.votes[id];
          }
        }
      }
      // One anonymous vote per voter ID, same sweep: drop any earlier
      // vote carrying this code's hash from another device.
      if (anonHash) {
        for (const id of Object.keys(s.votes || {})) {
          if (id !== deviceId && (s.votes[id].anonHash || "") === anonHash) {
            delete s.votes[id];
          }
        }
      }
      s.votes[deviceId] = { games: picked, attendance: body.attendance, name, otherSuggestion, dreamport, anonHash: storedAnonHash, updatedAt: new Date().toISOString() };
      // A first-time custom name joins the voter list in the same
      // write as the vote (Ben, 29 Nov 2026): the voter is then a
      // listed voter next time — and pickable as a Required voter.
      // Blank/anonymous names are never added, and an existing name
      // (any casing) is never duplicated.
      if (name) s.voterNames = S.addVoterNameIfNew(s.voterNames, name);
      // Email subscription follows the vote identity. The manage
      // secret signs unsubscribe tokens, so make sure one exists.
      if (emailSection && !honeypot) {
        S.ensureManageSecret(s);
        if (voterEmail) {
          // One shared record for admin + voter, keyed by email:
          // if this vote's email is (or replaces) the admin's
          // subscription, Manage follows the same record.
          if (s.adminNotificationEmail && (s.adminNotificationEmail === voterEmail ||
              (prevSub && prevSub.email === s.adminNotificationEmail))) {
            s.adminNotificationEmail = voterEmail;
          }
          const nowIso = new Date().toISOString();
          s.emailSubscriptions = S.upsertEmailSubscription(s.emailSubscriptions, {
            id: crypto.randomBytes(8).toString("hex"),
            identity: voterIdentity,
            email: voterEmail,
            prefs: voterPrefs,
            subscribedWeek: week,
            createdAt: nowIso,
            updatedAt: nowIso,
          }).subscriptions;
          if (ipHash) {
            s.emailSendLog = [...S.cleanEmailSendLog(s.emailSendLog), { ipHash, at: Date.now() }].slice(-200);
          }
        } else {
          s.emailSubscriptions = S.removeEmailSubscription(s.emailSubscriptions, voterIdentity, "");
        }
      }
      // All-votes-made is stamped here, in the same write as the vote,
      // so it can only fire once per week: the flag is per-week state.
      // It clears again if the set stops being complete (e.g. the
      // Required voters list was edited, or a voter changed their name
      // away from a required name), so the next completing vote fires.
      if (S.allVotesComplete(s)) s.allVotesNotified = true;
      else if (s.allVotesNotified) s.allVotesNotified = false;
    }));
    // Email notifications (never block the vote on a send failure).
    // One address, one email per event (Ben, 13 Dec 2026): when the
    // voter's own confirmation is due, it replaces the admin
    // new-vote / vote-changed / all-votes copies to that same
    // address (the confirmation carries the tally, and the
    // all-required line is folded in). Personal new-votes /
    // all-required subscriptions likewise skip addresses the admin
    // route already emailed for that event.
    try {
      const recipients = S.cleanEmails((updated.notifications && updated.notifications.emails) || []) || [];
      const results = S.computeResults(updated);
      const myVote = { games: picked, attendance: body.attendance, name, otherSuggestion, dreamport };
      const allRequiredNow = updated.allVotesNotified && !wasAllNotified;
      const subs = S.cleanEmailSubscriptions(updated.emailSubscriptions);
      const adminSet = new Set(recipients);
      const sentIds = [];
      let confirmationSentTo = "";
      const mySub = subs.find(
        (x) => (voterEmail && x.email === voterEmail) || x.identity === voterIdentity
      ) || null;
      const confirmationDue = !!(
        mySub && mySub.prefs.confirm && !confirmationRateLimited &&
        (!effectivePrev || isChanged || emailPrefsChanged)
      );
      // Admin alerts, excluding the voter when their confirmation
      // covers this event.
      const adminRecipients = confirmationDue
        ? S.excludeEmailRecipients(recipients, [mySub.email])
        : recipients;
      const adminEmailed = new Set();
      if (adminRecipients.length) {
        if (!effectivePrev && S.notificationEnabled(updated, "newVote")) {
          const note = Notify.newVoteEmail(myVote, results, week);
          await Notify.sendEmail(adminRecipients, note.subject, note.text);
          adminRecipients.forEach((e) => adminEmailed.add(e));
        } else if (isChanged && S.notificationEnabled(updated, "voteChanged")) {
          const note = Notify.voteChangedEmail(myVote, results, week);
          await Notify.sendEmail(adminRecipients, note.subject, note.text);
          adminRecipients.forEach((e) => adminEmailed.add(e));
        }
        if (allRequiredNow && S.notificationEnabled(updated, "allVotes")) {
          const note = Notify.allVotesEmail(updated.requiredVoters || [], results, week);
          await Notify.sendEmail(adminRecipients, note.subject, note.text);
          adminRecipients.forEach((e) => adminEmailed.add(e));
        }
      }
      if (confirmationDue) {
        const note = Notify.voteConfirmationEmail(
          myVote, results, week, !!effectivePrev,
          allRequiredNow && (mySub.prefs.allRequired || adminSet.has(mySub.email))
        );
        if (await EmailSubs.sendToSubscriber(updated, mySub, note.subject, note.text)) {
          sentIds.push(mySub.id);
          confirmationSentTo = mySub.email;
        }
      }
      if (!effectivePrev) {
        const note = Notify.newVoteEmail(myVote, results, week);
        for (const sub of subs) {
          if (!sub.prefs.newVotes) continue;
          if (sub.email === confirmationSentTo) continue;
          if (mySub && sub.email === mySub.email) continue;
          if (adminEmailed.has(sub.email) && S.notificationEnabled(updated, "newVote")) continue;
          if (await EmailSubs.sendToSubscriber(updated, sub, note.subject, note.text)) sentIds.push(sub.id);
        }
      }
      if (allRequiredNow) {
        const due = subs.filter(
          (sub) => sub.prefs.allRequired && sub.lastAllRequiredWeek !== week &&
            sub.email !== confirmationSentTo &&
            !(adminEmailed.has(sub.email) && S.notificationEnabled(updated, "allVotes"))
        );
        if (due.length) {
          const note = Notify.allVotesEmail(updated.requiredVoters || [], results, week);
          const dueSent = [];
          for (const sub of due) {
            if (await EmailSubs.sendToSubscriber(updated, sub, note.subject, note.text)) dueSent.push(sub.id);
          }
          await EmailSubs.recordSends(week, dueSent, { ids: due.map((d) => d.id), field: "lastAllRequiredWeek", week });
        }
      }
      if (sentIds.length) await EmailSubs.recordSends(week, [...new Set(sentIds)], null);
      if (emailSection && !honeypot) {
        await S.syncEmailSubscriptionsToOtherWeek(week, S.cleanEmailSubscriptions(updated.emailSubscriptions));
      }
      await EmailSubs.processNextWeekOpen(S.nextSundayKey());
    } catch (e) {
      console.error("vote notification failed", e);
    }
    // "Also request this for next week's poll" (Ben, 29 Nov 2026):
    // file the Other suggestion as a game request, exactly as
    // /api/request would — same name handling, same Steam lookup, same
    // game-request email. Never duplicates: a pending or approved
    // request for the same game (any casing) means no new request, and
    // a suggestion that is already one of this week's poll games is
    // already in next week's carry-over, so it needs no request either.
    // A failed request never fails the vote that was already saved.
    let requestCreated = false;
    let requestDuplicate = false;
    let requestError = null;
    if (requestOther) {
      try {
        const fresh = await S.readState(week);
        const st = fresh.state;
        const sugPlain = plainGameName(otherSuggestion);
        const alreadyInPoll = (st.games || []).some(
          (g) => !S.isOtherLine(g.line) && plainGameName(g.line) === sugPlain
        );
        const alreadyRequested = (st.requests || []).some(
          (r) =>
            (r.status === "pending" || r.status === "approved") &&
            plainGameName(r.name) === sugPlain
        );
        if (alreadyInPoll || alreadyRequested) {
          requestDuplicate = true;
        } else if (st.permissions.requests === "disabled") {
          requestError = "requests-disabled";
        } else {
          const cleaned = S.cleanRequest({ name: otherSuggestion, by: name });
          if (!cleaned) {
            requestError = "bad-request";
          } else {
            const links = S.normaliseLinks(cleaned.links || [], cleaned.link);
            const hasSteam = links.some((l) => S.storeKeyForUrl(l.url) === "steam");
            if (!hasSteam) {
              try {
                const steam = await Steam.findSteamByName(cleaned.name);
                if (steam) links.push({ label: "Steam", url: steam.url });
              } catch (e) {
                console.error("vote request Steam lookup failed", e);
              }
            }
            const byRaw = (cleaned.by || "").trim();
            const canonicalBy =
              !byRaw || byRaw.toLowerCase() === "anonymous"
                ? ""
                : (st.voterNames || []).find((n) => String(n).trim().toLowerCase() === byRaw.toLowerCase()) || byRaw;
            const req0 = {
              id: crypto.randomBytes(6).toString("hex"),
              ...cleaned,
              by: canonicalBy,
              links,
              status: "pending",
              createdAt: new Date().toISOString(),
              ownerHash: S.requestOwnerHash(deviceId),
            };
            await S.updateState(week, (s) => {
              if (canonicalBy) s.voterNames = S.addVoterNameIfNew(s.voterNames, canonicalBy);
              s.requests.unshift(req0);
            });
            requestCreated = true;
            try {
              const recipients = S.cleanEmails((st.notifications && st.notifications.emails) || []) || [];
              if (recipients.length && S.notificationEnabled(st, "gameRequest")) {
                const note = Notify.newRequestEmail(S.normaliseRequest(req0));
                await Notify.sendEmail(recipients, note.subject, note.text);
              }
            } catch (e) {
              console.error("vote request notification failed", e);
            }
          }
        }
      } catch (e) {
        console.error("vote request creation failed", e);
        requestError = "request-failed";
      }
    }
    const resultsVisible = updated.permissions.results === "everyone" || isAdmin;
    // Re-read so the results include the request only in the sense
    // that nothing about the vote changed — requests don't affect
    // results, so the vote-time results stay correct as computed.
    return json(res, 200, {
      ok: true,
      week,
      results: resultsVisible ? S.computeResults(updated) : null,
      resultsHidden: !resultsVisible,
      myVote: { games: picked, attendance: body.attendance, name, otherSuggestion, dreamport },
      // A freshly issued anonymous voter ID, when this vote got one
      // (first anonymous vote, or replacing one that never had a
      // code). The client shows it once and stores it locally; the
      // server never returns it again, and never returns the hash.
      anonToken: newAnonToken || null,
      requestCreated,
      requestDuplicate,
      requestError,
      // True when this vote's custom name was new and has just joined
      // the voter list; the vote page can say so in its confirmation.
      voterAdded: !!name && !wasInVoterNames,
      myEmailNotifications: voterEmail ? { email: voterEmail, prefs: voterPrefs } : null,
      voterNames: updated.voterNames || [],
    });
  } catch (e) {
    console.error("POST /api/vote failed", e);
    return json(res, 500, { error: "vote-failed" });
  }
};
