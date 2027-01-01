/* Manage API — the only place the shared poll can be changed for everyone.
   GET  /api/manage            -> { passcodeSet, manageMode, permissions } (no token needed)
   GET  /api/manage?weeks=1    -> past weeks + results (public, no token needed:
                                  results are visible to everyone unless the
                                  results permission is admin-only — see below)
   POST /api/manage { action, ... }
     setup           { passcode }            first run only; sets the admin passcode
     verify          { passcode }            returns an unlock token (admin)
     change-passcode { token, newPasscode }  admin only; replaces the passcode
     set-manage-mode { token, mode }        admin only; mode "open" | "admin-only"
                                             (kept for compatibility; sets permissions.manage)
     set-permissions { token, permissions } admin only; sets any of
                                             { results: "everyone"|"admin",
                                               vote: "everyone"|"admin",
                                               manage: "open"|"admin-only",
                                               requests: "allowed"|"disabled" }
     set-games       { token?, games }       replace this week's games
     approve-request { token?, id }          request -> approved, added to next-week draft
     reject-request  { token?, id }          request -> not picked
     delete-request  { token, id }           admin only; request removed
                                             permanently from the list
                                             (declining only marks it
                                             "not picked" — it stays
                                             listed until deleted)
     set-next-week   { token?, games }       replace the next-week draft
     set-voter-names { token, names }        admin only; replace the
                                             shared voter-name list
     set-notifications { token, emails }     admin only; set the email
                                             notification recipients
     set-notification-toggles { token, enabled?, toggles? }
                                             admin only; master on/off
                                             plus one switch per email
                                             kind (newVote, voteChanged,
                                             allVotes, gameRequest,
                                             saturdayReminder)
     set-required-voters { token, names }     admin only; the list that
                                             defines "all votes made"
     bump-pick           { token, name }       admin only; move a suggested
                                             game to position 10 of the
                                             Ben & NeonOtter picks order
     set-other-enabled   { token, enabled }    admin only; whether the
                                             built-in "Other" option
                                             appears in the poll at all
     send-test-notification { token }        admin only; send a test email
                                             to the notification recipients
    get-email-prefs { token, email? }       admin only; own vote-email prefs
                                             + every voter's subscription
    set-email-prefs { token, email, prefs?, remove? }
                                             admin only; save/remove own prefs
    list-email-subscriptions { token }      admin only; who/address/prefs
                                             for every email subscription
     list-votes      { token }               admin only; every vote in
                                             the current and next week
                                             (device ids included as the
                                             vote key; anon hashes never)
     edit-vote       { token, week, id, games, attendance, name?,
                       otherSuggestion? }    admin only; replace one
                                             vote's fields in that week
     delete-vote     { token, week, id }     admin only; remove one vote
                                             from that week
   Vote management (Ben, 12 Dec 2026) always needs a valid admin
   token, even in "open" manage mode — like delete-request. It works
   after voting closes for a week; that is the point of admin. The
   token is checked against the current week's secret (the one
   verify issues from), whichever week the vote belongs to.
   Permissions (state.permissions, defaults: results "everyone",
   vote "everyone", manage "admin-only", requests "allowed"):
     manage "open"       — anyone can use the edit actions above, no token needed.
     manage "admin-only" — only someone unlocked with the admin passcode (a valid
                    token) can use them; everyone else gets 401.
   The permissions only ever gate changing things and, for results and vote,
   seeing and casting as described in /api/state and /api/vote. Reading games
   and existing requests stays public.
   The passcode is stored only as a scrypt hash in the private Blob state.
   Unlock tokens are HMAC-signed with a secret that lives only in that
   state blob, are valid for 12 hours, and are kept in sessionStorage.
   Verify is rate-limited server-side: after 5 wrong guesses, further
   verify attempts return 429 `too-many-attempts` for 15 minutes (the
   counter resets on a successful verify). Voting and state reads are
   never throttled. */
"use strict";

const { json, readJsonBody, bearerToken } = require("../lib/http");
const S = require("../lib/state");
const { addTombstone, trackEmailRemovals } = require("../lib/tombstones");
const Notify = require("../lib/notify");
const EmailSubs = require("../lib/email-subs");
const Dreamport = require("../lib/dreamport");
const crypto = require("node:crypto");

function authed(state, req, body) {
  const token = (body && body.token) || bearerToken(req);
  return S.verifyManageToken(token, state.manageSecret);
}

// True when this request may change the poll: in "open" manage mode anyone
// may; in "admin-only" mode only a valid admin token may.
function canEdit(state, req, body) {
  if (state.permissions.manage === "open") return true;
  return authed(state, req, body);
}

module.exports = async function handler(req, res) {
  const week = S.nextSundayKey();

  if (req.method === "GET") {
    try {
      const url = new URL(req.url, "http://localhost");
      const { state } = await S.readState(week);
      if (url.searchParams.get("weeks") !== "1") {
        return json(res, 200, {
          passcodeSet: !!state.passcode,
          dreamportAdminLinked: !!S.cleanDreamportAdmin(state.dreamportAdmin),
          manageMode: state.permissions.manage,
          permissions: state.permissions,
          voterNames: state.voterNames || [],
          notifications: {
            emails: (state.notifications && state.notifications.emails) || [],
            // Only whether a key is set — the key itself is never exposed.
            configured: Notify.isEmailConfigured(),
            enabled: !!(state.notifications && state.notifications.enabled !== false),
            toggles: (state.notifications && state.notifications.toggles) || { ...S.DEFAULT_NOTIFICATION_TOGGLES },
          },
          requiredVoters: state.requiredVoters || [...S.DEFAULT_REQUIRED_VOTERS],
          otherEnabled: state.otherEnabled !== false,
        });
      }
      // Past-week results are read-only. They are public unless the results
      // permission is admin-only — then only the admin can see them.
      if (state.permissions.results === "admin" && !authed(state, req, null)) {
        return json(res, 401, { error: "unauthorised" });
      }
      const weeks = await S.listWeeks();
      return json(res, 200, { weeks });
    } catch (e) {
      console.error("GET /api/manage failed", e);
      return json(res, 500, { error: "manage-unavailable" });
    }
  }

  if (req.method !== "POST") return json(res, 405, { error: "method-not-allowed" });

  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return json(res, 400, { error: "bad-json" });
  }

  try {
    if (body.action === "setup") {
      if (typeof body.passcode !== "string" || body.passcode.length < 4 || body.passcode.length > 128) {
        return json(res, 400, { error: "passcode-too-short" });
      }
      const { state } = await S.readState(week);
      if (state.passcode) return json(res, 409, { error: "passcode-already-set" });
      const updated = await S.updateState(week, (s) => {
        s.passcode = S.makePasscodeRecord(body.passcode);
        S.ensureManageSecret(s);
      });
      const token = S.issueManageToken(updated.manageSecret);
      return json(res, 200, { ok: true, token });
    }

    if (body.action === "verify") {
      const { state } = await S.readState(week);
      if (!state.passcode) return json(res, 409, { error: "no-passcode-set" });
      const nowMs = Date.now();
      // Rate limit: after 5 wrong guesses, verify is locked for 15 minutes.
      const lockedFor = S.verifyLockoutSeconds(state.passcodeAttempts, nowMs);
      if (lockedFor > 0) {
        return json(res, 429, { error: "too-many-attempts", retryAfterSeconds: lockedFor });
      }
      if (!S.verifyPasscode(body.passcode, state.passcode)) {
        await S.updateState(week, (s) => {
          s.passcodeAttempts = S.nextFailedAttempts(s.passcodeAttempts, nowMs);
        });
        return json(res, 401, { error: "wrong-passcode" });
      }
      // Success resets the failure counter (and persists the signing
      // secret if this state predates it, so the token issued here
      // stays valid for later calls).
      const hadSecret = !!state.manageSecret;
      const hadAttempts = !!state.passcodeAttempts;
      const token = S.issueManageToken(S.ensureManageSecret(state));
      if (!hadSecret || hadAttempts) {
        await S.updateState(week, (s) => {
          S.ensureManageSecret(s);
          s.passcodeAttempts = null;
        });
      }
      return json(res, 200, { ok: true, token });
    }

    /* Dreamport account unlock (Ben, 27 Dec 2026): the one linked
       Dreamport account unlocks Manage without the passcode.
       Linking needs the passcode once (or an unlocked admin token),
       so no other Dreamport account can claim it. The one-time
       code is exchanged server-side; purpose must be
       vrpoll-manage, so a voter connect code cannot unlock. */
    if (body.action === "dreamport-unlock") {
      const { state } = await S.readState(week);
      if (!state.passcode) return json(res, 409, { error: "no-passcode-set" });
      const exchanged = await Dreamport.exchangeCode(body.code);
      if (!exchanged) return json(res, 502, { error: "dreamport-unavailable" });
      const d = exchanged.data || {};
      if (exchanged.status !== 200 || d.purpose !== "vrpoll-manage" ||
          !d.accountId || !d.user || !d.user.name) {
        return json(res, 401, { error: "dreamport-code-expired",
          note: "That Dreamport code expired or was already used. Tap Unlock with Dreamport again." });
      }
      const name = S.cleanVoterName(d.user.name) || "";
      const linked = S.cleanDreamportAdmin(state.dreamportAdmin);
      if (linked && S.isDreamportAdmin(state, d.accountId)) {
        const token = S.issueManageToken(S.ensureManageSecret(state));
        return json(res, 200, { ok: true, token, linked: true, name,
          dreamportToken: d.token || null });
      }
      if (authed(state, req, body)) {
        // Already unlocked as admin: link (or replace) this account.
        const link = { accountIdHash: S.dreamportAccountIdHash(d.accountId),
          name, linkedAt: new Date().toISOString() };
        const updated = await S.updateState(week, (s) => {
          S.ensureManageSecret(s); s.dreamportAdmin = link;
        });
        await S.syncDreamportAdminToNextWeek(week, updated.dreamportAdmin);
        return json(res, 200, { ok: true, linked: true, name,
          token: S.issueManageToken(updated.manageSecret),
          dreamportToken: d.token || null });
      }
      if (linked) {
        return json(res, 403, { error: "dreamport-not-admin", name,
          note: "That Dreamport account (" + name + ") is not the account linked to unlock Manage. Use the passcode, or login to Dreamport with the linked account." });
      }
      let secret = state.manageSecret;
      if (!secret) {
        const updated = await S.updateState(week, (s) => { S.ensureManageSecret(s); });
        secret = updated.manageSecret;
      }
      return json(res, 200, { ok: false, needsLink: true, name,
        ticket: S.issueDreamportLinkTicket(secret, d.accountId, name),
        dreamportToken: d.token || null,
        note: "Enter the Manage passcode once to link this Dreamport account. After that it unlocks Manage on its own." });
    }

    if (body.action === "dreamport-link") {
      const { state } = await S.readState(week);
      if (!state.passcode) return json(res, 409, { error: "no-passcode-set" });
      const ticket = S.verifyDreamportLinkTicket(body.ticket, state.manageSecret);
      if (!ticket) return json(res, 401, { error: "dreamport-link-expired",
        note: "That link step expired. Tap Unlock with Dreamport again." });
      const nowMs = Date.now();
      const lockedFor = S.verifyLockoutSeconds(state.passcodeAttempts, nowMs);
      if (lockedFor > 0) return json(res, 429, { error: "too-many-attempts", retryAfterSeconds: lockedFor });
      if (!S.verifyPasscode(body.passcode, state.passcode)) {
        await S.updateState(week, (s) => {
          s.passcodeAttempts = S.nextFailedAttempts(s.passcodeAttempts, nowMs);
        });
        return json(res, 401, { error: "wrong-passcode" });
      }
      const link = { accountIdHash: ticket.accountIdHash, name: ticket.name,
        linkedAt: new Date().toISOString() };
      const updated = await S.updateState(week, (s) => {
        S.ensureManageSecret(s);
        s.dreamportAdmin = link;
        s.passcodeAttempts = null;
      });
      await S.syncDreamportAdminToNextWeek(week, updated.dreamportAdmin);
      return json(res, 200, { ok: true, linked: true, name: ticket.name,
        token: S.issueManageToken(updated.manageSecret) });
    }

    if (body.action === "dreamport-status" || body.action === "dreamport-unlink") {
      const { state } = await S.readState(week);
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      if (body.action === "dreamport-unlink") {
        const updated = await S.updateState(week, (s) => { s.dreamportAdmin = null; });
        await S.syncDreamportAdminToNextWeek(week, updated.dreamportAdmin);
        return json(res, 200, { ok: true, linked: false, name: "" });
      }
      const link = S.cleanDreamportAdmin(state.dreamportAdmin);
      return json(res, 200, { ok: true, linked: !!link, name: link ? link.name : "" });
    }

    // Admin-only actions: flipping the mode and changing the passcode
    // always need a valid admin token, in both modes.
    const { state } = await S.readState(week);

    if (body.action === "set-manage-mode") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      if (body.mode !== "open" && body.mode !== "admin-only") {
        return json(res, 400, { error: "bad-mode" });
      }
      const updated = await S.updateState(week, (s) => {
        s.permissions.manage = body.mode;
      });
      return json(res, 200, { ok: true, manageMode: updated.permissions.manage, permissions: updated.permissions });
    }

    if (body.action === "set-permissions") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const p = body.permissions;
      if (!p || typeof p !== "object") return json(res, 400, { error: "bad-permissions" });
      const next = {};
      if (p.results !== undefined) {
        if (p.results !== "everyone" && p.results !== "admin") return json(res, 400, { error: "bad-permissions" });
        next.results = p.results;
      }
      if (p.vote !== undefined) {
        if (p.vote !== "everyone" && p.vote !== "admin") return json(res, 400, { error: "bad-permissions" });
        next.vote = p.vote;
      }
      if (p.manage !== undefined) {
        if (p.manage !== "open" && p.manage !== "admin-only") return json(res, 400, { error: "bad-permissions" });
        next.manage = p.manage;
      }
      if (p.requests !== undefined) {
        if (p.requests !== "allowed" && p.requests !== "disabled") return json(res, 400, { error: "bad-permissions" });
        next.requests = p.requests;
      }
      const updated = await S.updateState(week, (s) => {
        Object.assign(s.permissions, next);
      });
      return json(res, 200, { ok: true, permissions: updated.permissions });
    }

    if (body.action === "change-passcode") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      if (typeof body.newPasscode !== "string" || body.newPasscode.length < 4 || body.newPasscode.length > 128) {
        return json(res, 400, { error: "passcode-too-short" });
      }
      await S.updateState(week, (s) => {
        s.passcode = S.makePasscodeRecord(body.newPasscode);
        S.ensureManageSecret(s);
      });
      return json(res, 200, { ok: true });
    }

    // Voter names (admin only, always needs a token). Replacing the
    // list never renames votes already cast — votes store the name the
    // voter chose as a plain string.
    if (body.action === "set-voter-names") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const names = S.cleanVoterNames(body.names);
      if (names === null) return json(res, 400, { error: "bad-names" });
      const updated = await S.updateState(week, (s) => {
        const kept = new Set(names.map((n) => n.toLowerCase()));
        for (const gone of (s.voterNames || []).filter((n) => !kept.has(n.toLowerCase())))
          addTombstone(s, "voterName", gone);
        s.voterNames = names;
        // A required voter removed from the voter-name list can no
        // longer vote as that name, so drop it from Required voters
        // too — otherwise "all votes made" could never fire.
        s.requiredVoters = S.filterRequiredVotersToVoterNames(s.requiredVoters, names);
        s.allVotesNotified = S.allVotesComplete(s);
      });
      return json(res, 200, { ok: true, voterNames: updated.voterNames, requiredVoters: updated.requiredVoters });
    }

    // Email notification recipients (admin only, always needs a token).
    // Nothing is pre-filled — the admin adds their own addresses in Manage.
    // Preserves the master/toggles settings — this action only changes
    // the recipient list.
    if (body.action === "set-notifications") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const emails = S.cleanEmails(body.emails);
      if (emails === null) return json(res, 400, { error: "bad-emails" });
      const updated = await S.updateState(week, (s) => {
        s.notifications = { ...S.normaliseNotificationSettings(s.notifications), emails };
      });
      return json(res, 200, { ok: true, notifications: { emails: updated.notifications.emails, configured: Notify.isEmailConfigured(), enabled: updated.notifications.enabled, toggles: updated.notifications.toggles } });
    }

    // Email notification toggles (admin only): master on/off plus one
    // switch per email kind. Master off suppresses every email.
    if (body.action === "set-notification-toggles") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const next = {};
      if (body.enabled !== undefined) {
        if (typeof body.enabled !== "boolean") return json(res, 400, { error: "bad-toggles" });
        next.enabled = body.enabled;
      }
      if (body.toggles !== undefined) {
        if (!body.toggles || typeof body.toggles !== "object") return json(res, 400, { error: "bad-toggles" });
        for (const k of S.NOTIFICATION_TOGGLE_KEYS) {
          if (body.toggles[k] !== undefined && typeof body.toggles[k] !== "boolean") {
            return json(res, 400, { error: "bad-toggles" });
          }
        }
        next.toggles = body.toggles;
      }
      const updated = await S.updateState(week, (s) => {
        const cur = S.normaliseNotificationSettings(s.notifications);
        if (next.enabled !== undefined) cur.enabled = next.enabled;
        if (next.toggles) Object.assign(cur.toggles, next.toggles);
        s.notifications = cur;
      });
      return json(res, 200, { ok: true, notifications: { emails: updated.notifications.emails, configured: Notify.isEmailConfigured(), enabled: updated.notifications.enabled, toggles: updated.notifications.toggles } });
    }

    // Required voters (admin only): the list that defines "all votes
    // made". Editing it re-evaluates the per-week flag, so a list that
    // stops being complete can fire again when it completes.
    if (body.action === "set-required-voters") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const names = S.cleanVoterNames(body.names);
      if (names === null) return json(res, 400, { error: "bad-names" });
      // Required voters may only be names from the existing voter-name
      // list — a name has to be added there first. Reject anything
      // else rather than silently storing a name nobody can vote as.
      const allowed = S.filterRequiredVotersToVoterNames(names, state.voterNames);
      if (allowed.length !== names.length) return json(res, 400, { error: "bad-names" });
      const updated = await S.updateState(week, (s) => {
        s.requiredVoters = allowed;
        s.allVotesNotified = S.allVotesComplete(s);
      });
      return json(res, 200, { ok: true, requiredVoters: updated.requiredVoters });
    }

    if (body.action === "send-test-notification") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const emails = (state.notifications && state.notifications.emails) || [];
      if (!Notify.isEmailConfigured()) return json(res, 400, { error: "email-not-configured" });
      if (!emails.length) return json(res, 400, { error: "no-recipients" });
      const result = await Notify.sendEmail(
        emails,
        "Sunday VR: test notification",
        "This is a test email from your Sunday VR poll — notifications are working.\n\nManage the poll here: " + Notify.MANAGE_URL
      );
      if (!result.ok) return json(res, 502, { error: result.error || "send-failed" });
      return json(res, 200, { ok: true });
    }


    // Admin's own per-voter email preferences (Ben, 13 Dec 2026):
    // the same option set as the vote form, one shared record keyed
    // by email — saving here updates the record the vote form uses
    // and vice versa. The address is picked from the admin alert
    // addresses (no second email field in Manage). Admin token
    // always required. The response also carries every voter's
    // subscription (who, address, preferences, week) for the
    // read-only admin list Ben asked for — admin only, never public.
    if (body.action === "get-email-prefs" || body.action === "set-email-prefs" ||
        body.action === "list-email-subscriptions" || body.action === "edit-email") {
      const { state } = await S.readState(week);
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const subs = S.cleanEmailSubscriptions(state.emailSubscriptions);
      const adminEmail = state.adminNotificationEmail || "";
      const subscriptionsFor = async (currentState) => {
        const { state: nextState } = await S.readState(S.nextWeekKey());
        return S.adminEmailSubscriptionList([
          { week, state: currentState },
          { week: S.nextWeekKey(), state: nextState },
        ]);
      };
      if (body.action === "list-email-subscriptions") {
        return json(res, 200, { ok: true, subscriptions: await subscriptionsFor(state) });
      }
      /* Edit an email address (Ben, 13 Dec 2026): admin can edit any
         address on this page — an admin alert address, their own, or
         a voter's. The subscription (preferences, markers, id) moves
         to the new address, the old address is removed from the
         alert list and admin pointer, and a confirmation goes to the
         new address when that subscription has confirmation on.
         A new address already belonging to another subscription is
         merged into one record (preferences union) — admin-authenticated
         here, so Ben editing his admin address onto his own voter
         address joins the two records instead of being refused as
         "already used by another voter" (himself). The vote form still
         refuses clashes. Editing an alert address to one already
         listed de-duplicates the list. */
      if (body.action === "edit-email") {
        const oldEmail = typeof body.oldEmail === "string" ? body.oldEmail.trim().toLowerCase() : "";
        const newEmail = typeof body.newEmail === "string" ? body.newEmail.trim().toLowerCase() : "";
        if (!S.isValidEmail(oldEmail) || !S.isValidEmail(newEmail)) {
          return json(res, 400, { error: "bad-email" });
        }
        const notifyList = (state.notifications && state.notifications.emails) || [];
        const existing = subs.find((x) => x.email === oldEmail) || null;
        if (!existing && !notifyList.includes(oldEmail) && adminEmail !== oldEmail) {
          return json(res, 404, { error: "email-not-found" });
        }
        const applyEdit = trackEmailRemovals((s2) => {
          S.ensureManageSecret(s2);
          s2.emailSubscriptions = S.mergeEmailSubscriptions(
            s2.emailSubscriptions, oldEmail, newEmail).subscriptions;
          if (s2.adminNotificationEmail === oldEmail) s2.adminNotificationEmail = newEmail;
          const n = S.normaliseNotificationSettings(s2.notifications);
          n.emails = S.replaceEmailInList(n.emails, oldEmail, newEmail);
          s2.notifications = n;
        });
        const updated = await S.updateState(week, applyEdit);
        await S.syncEmailSubscriptionsToOtherWeek(week, updated.emailSubscriptions);
        try { await S.updateState(S.nextWeekKey(), applyEdit); }
        catch (e) { console.error("edit-email other-week sync failed", e); }
        let confirmationSent = false;
        const mySub = S.cleanEmailSubscriptions(updated.emailSubscriptions)
          .find((x) => x.email === newEmail) || null;
        if (mySub && mySub.prefs.confirm && oldEmail !== newEmail) {
          try {
            const note = Notify.emailChangedEmail(oldEmail, newEmail);
            if (await EmailSubs.sendToSubscriber(updated, mySub, note.subject, note.text)) {
              confirmationSent = true;
              await EmailSubs.recordSends(week, [mySub.id], null);
            }
          } catch (e) { console.error("edit-email confirmation failed", e); }
        }
        return json(res, 200, {
          ok: true, email: newEmail, oldEmail, confirmationSent,
          notifications: {
            emails: updated.notifications.emails,
            configured: Notify.isEmailConfigured(),
            enabled: updated.notifications.enabled,
            toggles: updated.notifications.toggles,
          },
          subscriptions: await subscriptionsFor(updated),
        });
      }
      if (body.action === "get-email-prefs") {
        // Optional email: the address picked in Manage. Defaults to
        // the admin's linked address, else the first alert address.
        const wanted = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const email = (wanted && S.isValidEmail(wanted) ? wanted : "") ||
          adminEmail || ((state.notifications.emails || [])[0] || "");
        const mine = email ? subs.find((x) => x.email === email) : null;
        return json(res, 200, {
          ok: true,
          email,
          // Nothing saved yet: confirmation shown on, the rest off
          // (same defaults as the vote form), saved only on Save.
          prefs: mine ? mine.prefs : S.cleanEmailPrefs({}),
          saved: !!mine,
          subscriptions: await subscriptionsFor(state),
        });
      }
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (email && !S.isValidEmail(email)) return json(res, 400, { error: "bad-email" });
      const prefs = S.cleanEmailPrefs(body.prefs);
      const updated = await S.updateState(week, trackEmailRemovals((s2) => {
        S.ensureManageSecret(s2);
        if (!email || body.remove === true) {
          const target = email || s2.adminNotificationEmail;
          if (target) {
            s2.emailSubscriptions = S.removeEmailSubscription(s2.emailSubscriptions, "", target);
          }
          if (!email || s2.adminNotificationEmail === email) s2.adminNotificationEmail = "";
          return;
        }
        const existing = S.cleanEmailSubscriptions(s2.emailSubscriptions).find((x) => x.email === email);
        const nowIso = new Date().toISOString();
        s2.emailSubscriptions = S.upsertEmailSubscription(s2.emailSubscriptions, {
          id: crypto.randomBytes(8).toString("hex"),
          // Keep the vote identity when this email already has a
          // subscription, so the vote form keeps editing this record.
          identity: existing ? existing.identity : "admin:" + email,
          email,
          prefs,
          subscribedWeek: week,
          createdAt: nowIso,
          updatedAt: nowIso,
        }).subscriptions;
        s2.adminNotificationEmail = email;
      }));
      await S.syncEmailSubscriptionsToOtherWeek(week, updated.emailSubscriptions);
      // Keep the admin-email pointer in step in the other week too.
      try {
        const other = S.nextWeekKey();
        await S.updateState(other, (s2) => { s2.adminNotificationEmail = updated.adminNotificationEmail; });
      } catch (e) { console.error("admin email sync failed", e); }
      const savedSub = S.cleanEmailSubscriptions(updated.emailSubscriptions).find((x) => x.email === email);
      return json(res, 200, {
        ok: true, email, prefs: savedSub ? savedSub.prefs : prefs, saved: !!savedSub,
        subscriptions: await subscriptionsFor(updated),
      });
    }

    // Vote management (Ben, 12 Dec 2026): admin only, always needs a
    // valid token — even in "open" manage mode, like delete-request.
    // Works after voting closes; the deadline only binds voters.
    if (body.action === "list-votes" || body.action === "edit-vote" || body.action === "delete-vote") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const publicVote = (id, v, subs) => {
        // Admin-only list: includes the voter's email address and
        // which notifications are on (Ben, 13 Dec 2026).
        const identity = S.emailIdentity(v.name, v.anonHash, id);
        const sub = (subs || []).find((x) => x.identity === identity || x.identity === "device:" + id);
        return {
          id,
          name: v.name || "",
          games: v.games || [],
          attendance: v.attendance || "",
          otherSuggestion: v.otherSuggestion || "",
          dreamport: S.cleanDreamportPicks(v.dreamport),
          anonymous: !(v.name || ""),
          hasAnonCode: !!S.cleanAnonHash(v.anonHash),
          emailNotifications: sub
            ? Object.keys(sub.prefs).filter((k) => sub.prefs[k])
            : [],
          email: sub ? sub.email : "",
          emailPrefs: sub ? sub.prefs : null,
          updatedAt: v.updatedAt || "",
        };
      };
      if (body.action === "list-votes") {
        const weeksOut = [];
        for (const wk of [week, S.nextWeekKey()]) {
          const { state: ws } = await S.readState(wk);
          weeksOut.push({
            week: wk,
            dateStr: S.sundayDateStr(wk),
            isNextWeek: wk !== week,
            votingOpen: S.isVotingOpen(wk),
            games: (ws.games || []).map((g) => g.line),
            votes: Object.entries(ws.votes || {})
              .map(([id, v]) => publicVote(id, v, S.cleanEmailSubscriptions(ws.emailSubscriptions)))
              .sort((a, b) => (a.name || "￿").localeCompare(b.name || "￿")),
          });
        }
        return json(res, 200, { ok: true, weeks: weeksOut, languageRequests: state.languageRequests || [] });
      }
      const targetWeek = S.resolveTargetWeek(body.week);
      if (!targetWeek) return json(res, 400, { error: "bad-week" });
      if (typeof body.id !== "string" || !body.id) return json(res, 400, { error: "bad-id" });
      const { state: targetState } = await S.readState(targetWeek);
      const existing = (targetState.votes || {})[body.id];
      if (!existing) return json(res, 404, { error: "vote-not-found" });
      if (body.action === "delete-vote") {
        const removed = await S.updateState(targetWeek, trackEmailRemovals((s2) => {
          const gone = s2.votes[body.id] || {};
          delete s2.votes[body.id];
          s2.allVotesNotified = S.allVotesComplete(s2);
          s2.emailSubscriptions = S.removeEmailSubscription(
            s2.emailSubscriptions, S.emailIdentity(gone.name, gone.anonHash, body.id), "");
          s2.emailSubscriptions = S.removeEmailSubscription(s2.emailSubscriptions, "device:" + body.id, "");
        }));
        await S.syncEmailSubscriptionsToOtherWeek(targetWeek, removed.emailSubscriptions);
        return json(res, 200, { ok: true, deleted: true, week: targetWeek });
      }
      // edit-vote: same field validation as casting a vote. A
      // Dreamport-only vote may keep no normal games; its Dreamport
      // picks are preserved untouched by this edit.
      if (!Array.isArray(body.games)) {
        return json(res, 400, { error: "pick-a-game" });
      }
      if (!S.ATTENDANCE.includes(body.attendance)) {
        return json(res, 400, { error: "bad-attendance" });
      }
      const validLines = new Set(targetState.games.map((g) => g.line));
      const picked = [...new Set(body.games)]
        .filter((l) => typeof l === "string")
        .map((l) => S.normaliseOtherLine(l))
        .filter((l) => validLines.has(l));
      if (!picked.length && !S.cleanDreamportPicks(existing.dreamport).length) {
        return json(res, 400, { error: "pick-a-game" });
      }
      const name = S.cleanVoterName(body.name) || "";
      // One named vote per name: renaming onto a name that already
      // has a different vote is refused, never silently merged.
      if (name) {
        const clash = Object.entries(targetState.votes || {}).some(
          ([id, v]) => id !== body.id && (v.name || "").trim().toLowerCase() === name.toLowerCase()
        );
        if (clash) return json(res, 409, { error: "name-in-use" });
      }
      const otherSuggestion = picked.some((l) => S.isOtherLine(l))
        ? S.cleanOtherSuggestion(body.otherSuggestion)
        : "";
      const updated = await S.updateState(targetWeek, (s2) => {
        const v = s2.votes[body.id];
        if (!v) return;
        v.games = picked;
        v.attendance = body.attendance;
        v.name = name;
        v.otherSuggestion = otherSuggestion;
        // Named votes carry no anonymous code; an anonymous vote
        // keeps the code hash it already had (a vote renamed to
        // anonymous has none — its device can still change it).
        if (name) v.anonHash = "";
        v.updatedAt = new Date().toISOString();
        if (name) s2.voterNames = S.addVoterNameIfNew(s2.voterNames, name);
        s2.allVotesNotified = S.allVotesComplete(s2);
      });
      const saved = (updated.votes || {})[body.id];
      if (!saved) return json(res, 404, { error: "vote-not-found" });
      return json(res, 200, { ok: true, week: targetWeek, vote: publicVote(body.id, saved, S.cleanEmailSubscriptions(updated.emailSubscriptions)) });
    }

    // Edit actions: free for anyone in "open" mode, admin token required
    // in "admin-only" mode.
    if (!canEdit(state, req, body)) return json(res, 401, { error: "unauthorised" });

    if (body.action === "set-games") {
      const games = S.cleanGames(body.games);
      if (!games) return json(res, 400, { error: "bad-games" });
      // "Other" can never be deleted by a save (Ben, 29 Nov 2026):
      // it always stays in the games list, pinned last, and the
      // set-other-enabled toggle is now the only way to hide it.
      await S.updateState(week, (s) => {
        s.games = S.ensureOtherOption(games);
      });
      return json(res, 200, { ok: true });
    }

    if (body.action === "update-request") {
      // Edit a request before approval (Ben, 29 Nov 2026): change its
      // platform flags, or add another store link — either way the
      // flags/links then ride along when the request is approved.
      // Platforms replace the stored set (the checkboxes show the
      // whole set). `links` merges new links in, de-duplicated;
      // `setLinks` replaces the whole link set (used by the ✕ remove
      // button on a link) — removing a link never touches the
      // platform flags.
      const updated = await S.updateState(week, (s) => {
        const r = s.requests.find((x) => x.id === body.id);
        if (!r) return;
        if (body.platforms !== undefined) r.platforms = S.cleanPlatforms(body.platforms);
        if (body.setLinks !== undefined) {
          const replaced = S.normaliseLinks(body.setLinks, undefined);
          r.links = replaced;
          r.link = replaced.length ? replaced[0].url : "";
        } else if (body.links !== undefined || body.link !== undefined) {
          const merged = S.normaliseLinks([...(r.links || []), ...S.normaliseLinks(body.links, body.link)], r.link);
          r.links = merged;
          r.link = merged.length ? merged[0].url : r.link || "";
        }
      });
      const found = updated.requests.some((r) => r.id === body.id);
      if (!found) return json(res, 404, { error: "request-not-found" });
      return json(res, 200, { ok: true });
    }

    if (body.action === "approve-request") {
      // Platform flags the admin ticked at approve time (Ben, 29 Nov
      // 2026): e.g. "also on Meta Quest" with no link to paste. They
      // are stored as flags only — they never invent a store URL.
      const flagged = S.cleanPlatforms(body.platforms);
      const updated = await S.updateState(week, (s) => {
        const r = s.requests.find((x) => x.id === body.id);
        if (!r) return;
        r.status = "approved";
        if (!s.nextWeek.games) s.nextWeek.games = S.cloneGames(s.games);
        const line = r.name.trim();
        // Platforms: the request's own store links, plus any flags
        // set on the request itself (at request time or edited in
        // Manage before approval), plus any flags ticked at approve
        // time.
        const links = S.normaliseLinks(r.links, r.link);
        const platforms = S.cleanPlatforms([
          ...S.distinctStoreKeys(links),
          ...(r.platforms || []),
          ...flagged,
        ]);
        const existing = s.nextWeek.games.find((g) => g.line === line);
        if (existing) {
          // Already in the draft (e.g. re-approved): merge the new
          // platforms in rather than dropping them.
          existing.platforms = S.cleanPlatforms([...(existing.platforms || []), ...platforms]);
          if (!existing.links || !existing.links.length) existing.links = links;
        } else {
          s.nextWeek.games.push({
            line,
            tag: r.by ? "Requested by " + r.by : "Requested by the group",
            blurb: r.why || "",
            // Carry every resolved store link (Steam, Meta, ...) with it,
            // so the vote page can show them and the cross-platform badge.
            links,
            platforms,
          });
        }
      });
      const found = updated.requests.some((r) => r.id === body.id);
      if (!found) return json(res, 404, { error: "request-not-found" });
      // If early votes have already created next week's blob, its
      // games must follow the draft — otherwise early voters would
      // be voting on a list the main poll no longer shows.
      await S.syncDraftToNextWeek(week, updated.nextWeek.games);
      return json(res, 200, { ok: true, nextWeekDraft: updated.nextWeek.games });
    }

    if (body.action === "reject-request") {
      const updated = await S.updateState(week, (s) => {
        const r = s.requests.find((x) => x.id === body.id);
        if (r) r.status = "not-picked";
      });
      if (!updated.requests.some((r) => r.id === body.id)) {
        return json(res, 404, { error: "request-not-found" });
      }
      return json(res, 200, { ok: true });
    }

    // Delete a game request permanently (admin only, always needs a
    // valid token — even in "open" manage mode). This is the only way
    // a request leaves the list: "reject-request" only marks it
    // "not-picked" and it stays listed on Manage and the games page.
    // Deleting a request does not touch the next-week draft: if the
    // request was approved, its game stays in the draft until the
    // admin removes it there.
    if (body.action === "delete-request") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      if (typeof body.id !== "string" || !body.id) return json(res, 400, { error: "bad-id" });
      if (!state.requests.some((r) => r.id === body.id)) {
        return json(res, 404, { error: "request-not-found" });
      }
      await S.updateState(week, (s) => {
        s.requests = (s.requests || []).filter((x) => x.id !== body.id);
        addTombstone(s, "request", body.id);
      });
      return json(res, 200, { ok: true });
    }

    if (body.action === "set-next-week") {
      const games = S.cleanGames(body.games);
      if (!games) return json(res, 400, { error: "bad-games" });
      // Same as set-games: "Other" always stays in the draft, pinned
      // last — hiding it is the toggle's job, not a save's.
      const kept = S.ensureOtherOption(games);
      await S.updateState(week, (s) => {
        s.nextWeek.games = kept;
      });
      await S.syncDraftToNextWeek(week, kept);
      return json(res, 200, { ok: true });
    }

    // Bump a game into the top 10 of the Ben & NeonOtter picks order
    // (Ben, 29 Nov 2026): only the admin, always needs a valid token
    // — even in "open" manage mode, like delete-request. The game
    // must be a suggested game; the order is stored server-side so
    // the bump shows the same for everyone, and it is synced into
    // next week's blob so an early-voting week keeps it too.
    if (body.action === "bump-pick") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      const canonical = S.canonicalSuggestionName(body.name);
      if (!canonical) return json(res, 400, { error: "bad-game" });
      const updated = await S.updateState(week, (s) => {
        s.benPicksOrder = S.bumpBenPick(s.benPicksOrder, canonical);
      });
      await S.syncBenPicksOrderToNextWeek(week, updated.benPicksOrder);
      return json(res, 200, { ok: true, benPicksOrder: updated.benPicksOrder });
    }

    // Show or hide the built-in "Other" poll option (Ben, 29 Nov
    // 2026): admin only, always needs a valid token. Other stays in
    // the stored games list either way — this only gates whether it
    // is shown — so re-enabling brings it straight back.
    if (body.action === "set-other-enabled") {
      if (!authed(state, req, body)) return json(res, 401, { error: "unauthorised" });
      if (typeof body.enabled !== "boolean") return json(res, 400, { error: "bad-enabled" });
      const updated = await S.updateState(week, (s) => {
        s.otherEnabled = body.enabled;
      });
      await S.syncOtherEnabledToNextWeek(week, updated.otherEnabled);
      return json(res, 200, { ok: true, otherEnabled: updated.otherEnabled });
    }

    return json(res, 400, { error: "unknown-action" });
  } catch (e) {
    console.error("POST /api/manage failed", e);
    return json(res, 500, { error: "manage-failed" });
  }
};
