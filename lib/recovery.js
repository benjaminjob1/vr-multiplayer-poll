"use strict";
/* Automatic one-time recovery merge for the 27 Dec 2026 Vercel Blob
   suspension. The daily cron calls runBlobRecovery(); while Blob is
   still suspended it reports "waiting" and writes nothing. Once Blob
   access resumes it merges the newest pre-suspension week into the
   current Cloudflare state, backs up both sides first, then writes a
   done-marker so it never runs again.

   Safety rules: current (post-migration) data always wins conflicts.
   Old data only fills gaps: voter names, owned games, Steam links,
   email subscriptions, pending requests, language requests, and the
   Manage passcode / Dreamport-admin link if they were never reset.
   Old votes are only merged if recovery somehow runs in the same
   week they were cast; a past week's votes never enter a new week. */
const S = require("./state");
const cf = require("./cfstore");

const MARKER = "blob-recovery-2026-12.json";
const LAST_OLD_WEEK = "2027-01-03"; // next week may have existed pre-suspension

const lower = (v) => String(v || "").trim().toLowerCase();
function unionNames(current, old, cap) {
  const out = [];
  const seen = new Set();
  for (const n of [...(current || []), ...(old || [])]) {
    const v = S.cleanVoterName(n);
    if (!v || seen.has(lower(v))) continue;
    seen.add(lower(v)); out.push(v);
    if (cap && out.length >= cap) break;
  }
  return out;
}
function mergeOwned(current, old, canonicalNames) {
  const out = {};
  // Key by the voterNames spelling so exact lookups by canonical voter hit.
  const canon = new Map((canonicalNames || []).map((n) => [lower(n), n]));
  const keyFor = (voter) => canon.get(lower(voter)) ||
    Object.keys(out).find((k) => lower(k) === lower(voter)) || voter;
  for (const src of [old || {}, current || {}]) {
    for (const [voter, games] of Object.entries(src)) {
      const key = keyFor(voter);
      out[key] = out[key] || [];
      const seen = new Set(out[key].map((g) => lower(g.name)));
      for (const g of games || []) {
        if (seen.has(lower(g.name))) {
          // Current entry wins, but keep old links/device if current lacks them.
          if (src === current) {
            const i = out[key].findIndex((x) => lower(x.name) === lower(g.name));
            out[key][i] = { ...out[key][i], ...g,
              links: (g.links && g.links.length) ? g.links : out[key][i].links,
              link: g.link || out[key][i].link,
              deviceId: g.deviceId || out[key][i].deviceId,
              addedAt: g.addedAt || out[key][i].addedAt };
          }
          continue;
        }
        seen.add(lower(g.name)); out[key].push(g);
      }
    }
  }
  return S.normaliseOwnedGames(out);
}
function mergeByKey(current, old, keyFn) {
  const out = [];
  const seen = new Set();
  for (const item of [...(current || []), ...(old || [])]) {
    const k = keyFn(item);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(item);
  }
  return out;
}

/* Merge old (pre-suspension) state into current, in place. Pure and
   unit-testable: no storage access here. */
function mergePollState(current, old, currentWeek) {
  const sameWeek = old.week === currentWeek;
  const hadPasscode = !!current.passcode;
  current.voterNames = unionNames(current.voterNames, old.voterNames, S.MAX_VOTER_NAMES);
  current.requiredVoters = unionNames(current.requiredVoters, old.requiredVoters)
    .filter((n) => current.voterNames.some((v) => lower(v) === lower(n)));
  current.ownedGames = mergeOwned(current.ownedGames, old.ownedGames, current.voterNames);
  // Same canonical-spelling rule for Steam links (exact canonical lookup).
  const canon = new Map(current.voterNames.map((n) => [lower(n), n]));
  const curLinks = current.steamLinks || {};
  current.steamLinks = {};
  for (const src of [old.steamLinks || {}, curLinks])
    for (const [voter, link] of Object.entries(src))
      current.steamLinks[canon.get(lower(voter)) || voter] = link;
  current.emailSubscriptions = mergeByKey(current.emailSubscriptions, old.emailSubscriptions,
    (s) => lower(s && s.email));
  if (!current.adminNotificationEmail && old.adminNotificationEmail)
    current.adminNotificationEmail = old.adminNotificationEmail;
  current.languageRequests = mergeByKey(current.languageRequests, old.languageRequests,
    (r) => [r.language, r.note, r.contact, r.createdAt].join("|")).slice(0, 50);
  current.requests = mergeByKey(current.requests,
    (old.requests || []).filter((r) => r.status === "pending"),
    (r) => r.id || [r.name, r.by, r.createdAt].join("|"));
  current.benPicksOrder = S.cleanBenPicksOrder(
    unionNames(current.benPicksOrder, old.benPicksOrder, 40));
  if (!hadPasscode) {
    // Nobody reset Manage after the migration: restore the old setup.
    if (old.passcode) current.passcode = old.passcode;
    if (old.manageSecret) current.manageSecret = old.manageSecret;
    if (old.permissions) current.permissions = old.permissions;
    if (old.notifications) current.notifications = old.notifications;
    if (typeof old.otherEnabled === "boolean") current.otherEnabled = old.otherEnabled;
  }
  if (!current.dreamportAdmin && old.dreamportAdmin)
    current.dreamportAdmin = old.dreamportAdmin;
  if (sameWeek) {
    for (const [deviceId, vote] of Object.entries(old.votes || {}))
      if (!current.votes[deviceId]) current.votes[deviceId] = vote;
    if (!current.nextWeek.games && old.nextWeek && old.nextWeek.games)
      current.nextWeek.games = old.nextWeek.games;
  }
  return current;
}

async function runBlobRecovery() {
  if (!cf.enabled) return { status: "skipped", reason: "cloudflare-not-configured" };
  const marker = await cf.rawCurrent(MARKER);
  if (marker) return { status: "done", already: true };
  let paths;
  try {
    paths = await cf.listBlob("state-");
  } catch (e) {
    return { status: "waiting", reason: "blob-unavailable" };
  }
  const weeks = paths
    .map((p) => p.replace(/^state-/, "").replace(/\.json$/, ""))
    .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w) && w <= LAST_OLD_WEEK)
    .sort();
  const oldWeek = weeks[weeks.length - 1];
  if (!oldWeek) return { status: "waiting", reason: "no-old-state" };
  let oldText;
  try {
    oldText = await cf.rawBlob(S.statePath(oldWeek));
  } catch (e) {
    return { status: "waiting", reason: "blob-unavailable" };
  }
  if (!oldText) return { status: "waiting", reason: "old-state-missing" };
  const old = S.normaliseState(JSON.parse(oldText), oldWeek);

  const week = S.nextSundayKey();
  // Backups first (write-once): old Blob state and current state.
  await cf.backupOnce(`recovery-backup-old-${oldWeek}.json`, oldText);
  const curRaw = await cf.rawCurrent(S.statePath(week));
  if (curRaw) await cf.backupOnce(`recovery-backup-current-${week}.json`, curRaw.text);

  await S.updateState(week, (state) => { mergePollState(state, old, week); });
  // Keep an already-created next week in step, without creating one.
  const nk = S.nextWeekKey();
  if (await cf.rawCurrent(S.statePath(nk)))
    await S.updateState(nk, (state) => { mergePollState(state, old, nk); });

  await cf.put(MARKER, JSON.stringify({
    doneAt: new Date().toISOString(), oldWeek, mergedInto: week,
  }), { allowOverwrite: false }).catch((e) => {
    if (!/already exists/i.test(e.message || "")) throw e;
  });
  return { status: "done", oldWeek, mergedInto: week };
}

module.exports = { runBlobRecovery, mergePollState, MARKER };
