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
   week they were cast; a past week's votes never enter a new week.

   Deletions made on the current side are tombstoned (lib/tombstones.js)
   so old data cannot bring them back. Every run stages its plan before
   committing; see RECOVERY.md. */
const S = require("./state");
const cf = require("./cfstore");
const T = require("./tombstones");

const MARKER = "blob-recovery-2026-12.json";
const STAGING = "blob-recovery-staging-2026-12.json";
const LAST_OLD_WEEK = "2027-01-03"; // next week may have existed pre-suspension
const FIRST_CF_WEEK = "2026-12-27"; // first week that can hold current-side deletions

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

/* Drop old items the current side has deleted. Done before merging, so
   a game deleted and re-added does not pick up the old links either. */
function withoutDeleted(old, tombstones) {
  if (!tombstones.length) return old;
  const gone = T.tombstoneLookup(tombstones);
  const out = { ...old };
  for (const f of ["voterNames", "requiredVoters"])
    if (old[f]) out[f] = old[f].filter((n) => !gone("voterName", n));
  if (old.ownedGames) {
    out.ownedGames = {};
    for (const [voter, games] of Object.entries(old.ownedGames)) {
      const kept = (games || []).filter((g) => !gone("ownedGame", `${voter}|${g.name}`));
      if (kept.length) out.ownedGames[voter] = kept;
    }
  }
  if (old.steamLinks)
    out.steamLinks = Object.fromEntries(Object.entries(old.steamLinks)
      .filter(([voter]) => !gone("steamLink", voter)));
  if (old.emailSubscriptions)
    out.emailSubscriptions = old.emailSubscriptions
      .filter((s) => !gone("emailSubscription", s && s.email));
  if (old.adminNotificationEmail && gone("emailSubscription", old.adminNotificationEmail))
    out.adminNotificationEmail = "";
  if (old.requests)
    out.requests = old.requests.filter((r) => !(r.id && gone("request", r.id)));
  return out;
}

/* Merge old (pre-suspension) state into current, in place. Pure and
   unit-testable: no storage access here. extraTombstones carries
   deletions recorded in other weeks' current state. */
function mergePollState(current, oldState, currentWeek, extraTombstones) {
  const tombstones = T.unionTombstones(current.recoveryTombstones,
    oldState.recoveryTombstones, extraTombstones);
  const old = withoutDeleted(oldState, tombstones);
  if (tombstones.length) current.recoveryTombstones = tombstones;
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

const clone = (v) => JSON.parse(JSON.stringify(v));
// One Map of key -> value per record type, used for counts and decisions.
function pollRecords(state) {
  const map = (list, keyFn) => new Map((list || []).map((x) => [keyFn(x), x]));
  return {
    voterNames: map(state.voterNames, lower),
    ownedGames: new Map(Object.entries(state.ownedGames || {}).flatMap(([voter, games]) =>
      (games || []).map((g) => [`${lower(voter)}|${lower(g.name)}`, g]))),
    steamLinks: new Map(Object.entries(state.steamLinks || {})
      .map(([voter, link]) => [lower(voter), link])),
    emailSubscriptions: map(state.emailSubscriptions, (s) => lower(s && s.email)),
    requests: map(state.requests, (r) => r.id || [r.name, r.by, r.createdAt].join("|")),
    votes: new Map(Object.entries(state.votes || {})),
  };
}
function countPoll(state) {
  return Object.fromEntries(Object.entries(pollRecords(state)).map(([t, m]) => [t, m.size]));
}
const TOMBSTONE_KIND = { voterNames: "voterName", ownedGames: "ownedGame",
  steamLinks: "steamLink", emailSubscriptions: "emailSubscription", requests: "request" };

/* Dry-run view of one week's merge. Inputs are not mutated. Each
   decision is read off current vs old vs the real merge result. */
function planPollRecovery(current, old, currentWeek, extraTombstones) {
  const merged = mergePollState(clone(current), clone(old), currentWeek, extraTombstones);
  const gone = T.tombstoneLookup(merged.recoveryTombstones);
  const before = pollRecords(current), theirs = pollRecords(old), after = pollRecords(merged);
  const decisions = [];
  for (const [type, records] of Object.entries(theirs)) {
    for (const [key, item] of records) {
      let action;
      if (before[type].has(key)) {
        action = JSON.stringify(before[type].get(key)) === JSON.stringify(after[type].get(key))
          ? "keep-current" : "fill-gaps";
      } else if (after[type].has(key)) action = "restore";
      else if (TOMBSTONE_KIND[type] && gone(TOMBSTONE_KIND[type], key)) action = "skip-tombstone";
      else if (type === "votes" && old.week !== currentWeek) action = "skip-past-week";
      else if (type === "requests" && item.status !== "pending") action = "skip-not-pending";
      else action = "skip-other";
      decisions.push({ type, key, action });
    }
  }
  return { merged, decisions, counts: { before: countPoll(current), after: countPoll(merged) } };
}

const isPlain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function validatePollArchive(raw, week, label) {
  const bad = (why) => { throw new Error(`blob recovery ${label} archive invalid: ${why}`); };
  if (!isPlain(raw)) bad("not an object");
  if (raw.week !== week) bad(`week ${raw.week} != ${week}`);
  if (!Array.isArray(raw.games) || !raw.games.length ||
      raw.games.some((g) => !isPlain(g) || typeof g.line !== "string" || !g.line))
    bad("games missing or malformed");
  for (const f of ["votes", "ownedGames", "steamLinks"])
    if (!isPlain(raw[f])) bad(`${f} missing or malformed`);
  for (const f of ["requests", "languageRequests", "emailSubscriptions",
                   "voterNames", "requiredVoters", "benPicksOrder"])
    if (raw[f] !== undefined && !Array.isArray(raw[f])) bad(`${f} malformed`);
  for (const f of ["voterNames", "requiredVoters", "benPicksOrder"])
    if (Array.isArray(raw[f]) && raw[f].some((n) => typeof n !== "string"))
      bad(`${f} malformed`);
  if (raw.nextWeek !== undefined && !isPlain(raw.nextWeek)) bad("nextWeek malformed");
  return raw;
}
function parsePollArchive(text, week, label) {
  let raw;
  try { raw = JSON.parse(text); }
  catch (e) { throw new Error(`blob recovery ${label} archive corrupt: ${e.message}`); }
  return validatePollArchive(raw, week, label);
}

/* Every current-side week since the migration. A deletion is recorded
   in whichever week was live, and an already-created next week does not
   receive it at rollover, so recovery reads them all. */
async function currentWeeks(lastWeek) {
  const out = [];
  for (const d = new Date(`${FIRST_CF_WEEK}T00:00:00Z`);
       d.toISOString().slice(0, 10) <= lastWeek; d.setUTCDate(d.getUTCDate() + 7)) {
    const week = d.toISOString().slice(0, 10);
    const raw = await cf.rawCurrent(S.statePath(week));
    if (!raw) continue;
    let data;
    try { data = JSON.parse(raw.text); }
    catch (e) { throw new Error(`blob recovery current ${week} archive corrupt: ${e.message}`); }
    out.push({ week, data: data || {} });
  }
  return out;
}
/* What updateState would hand the mutator, built without readState,
   so planning reads only what is already stored. */
function planningBase(raw, week, earlier) {
  if (raw) return S.normaliseState(parsePollArchive(raw.text, week, "current"), week);
  // Week not created yet: approximate the rollover carry-over.
  const prev = earlier.filter((w) => w.week < week).pop();
  return { ...S.normaliseState(prev ? prev.data : {}, week),
    week, votes: {}, requests: [], nextWeek: { games: null } };
}
/* Fewer records than the commit produced means a lost write. More is
   fine: people keep using the site while this runs. */
async function verifyWeek(week, expected) {
  const raw = await cf.rawCurrent(S.statePath(week));
  const actual = raw ? countPoll(JSON.parse(raw.text)) : {};
  for (const [type, n] of Object.entries(expected)) {
    if (!(actual[type] >= n))
      throw new Error(`blob recovery verify failed: ${week} ${type} ${actual[type]} < ${n}`);
  }
}

async function runBlobRecoveryInner(opts) {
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
  if (!oldWeek) throw new Error("blob recovery old archive missing: no pre-suspension state listed");
  let oldText;
  try {
    oldText = await cf.rawBlob(S.statePath(oldWeek));
  } catch (e) {
    return { status: "waiting", reason: "blob-unavailable" };
  }
  if (!oldText) throw new Error(`blob recovery old archive missing: ${S.statePath(oldWeek)}`);
  const old = S.normaliseState(parsePollArchive(oldText, oldWeek, "old"), oldWeek);

  const week = S.nextSundayKey();
  const nk = S.nextWeekKey();
  // Preflight current state too: a corrupt current/next week must fail
  // before backups or any merge write, never halfway through.
  const curRaw = await cf.rawCurrent(S.statePath(week));
  if (curRaw) parsePollArchive(curRaw.text, week, "current");
  const nextRaw = await cf.rawCurrent(S.statePath(nk));
  if (nextRaw) parsePollArchive(nextRaw.text, nk, "current-next");

  // Plan from current state only (reads, no writes).
  const weekStates = await currentWeeks(nk);
  const tombstones = T.unionTombstones(...weekStates.map((w) => w.data.recoveryTombstones));
  const plan = planPollRecovery(planningBase(curRaw, week, weekStates), old, week, tombstones);
  const nextPlan = nextRaw
    ? planPollRecovery(planningBase(nextRaw, nk, weekStates), old, nk, tombstones) : null;
  const report = {
    oldWeek, mergedInto: week,
    // No stored current week yet: the base above is an estimate.
    provisional: !curRaw,
    decisions: plan.decisions, counts: plan.counts,
    nextWeek: nextPlan
      ? { week: nk, decisions: nextPlan.decisions, counts: nextPlan.counts } : null,
  };
  if (opts.dryRun) return { status: "dry-run", ...report };

  // Backups first (write-once): old Blob state and current state.
  await cf.backupOnce(`recovery-backup-old-${oldWeek}.json`, oldText);
  if (curRaw) await cf.backupOnce(`recovery-backup-current-${week}.json`, curRaw.text);

  // Stage the plan. A failure here aborts before any merge write; a
  // rerun overwrites the record with a fresh plan.
  await cf.put(STAGING, JSON.stringify({
    stagedAt: new Date().toISOString(), status: "staged", ...report,
    importedKeys: plan.decisions
      .filter((d) => d.action === "restore" || d.action === "fill-gaps")
      .map((d) => `${d.type}:${d.key}`),
  }), { access: "private", contentType: "application/json",
    addRandomSuffix: false, allowOverwrite: true });

  // Commit against whatever is current now, then read it back.
  const commit = async (target) => {
    let counts;
    await S.updateState(target, (state) => {
      mergePollState(state, old, target, tombstones);
      counts = countPoll(state);
    });
    await verifyWeek(target, counts);
  };
  await commit(week);
  // Keep an already-created next week in step, without creating one.
  if (nextRaw) await commit(nk);

  await cf.put(MARKER, JSON.stringify({
    doneAt: new Date().toISOString(), oldWeek, mergedInto: week,
  }), { allowOverwrite: false }).catch((e) => {
    if (!/already exists/i.test(e.message || "")) throw e;
  });
  return { status: "done", oldWeek, mergedInto: week };
}

/* opts.dryRun: validate and plan only, with zero writes. */
async function runBlobRecovery(opts) {
  try { return await runBlobRecoveryInner(opts || {}); }
  catch (e) {
    console.error("blob recovery failed:", e && e.message || e);
    throw e;
  }
}

module.exports = { runBlobRecovery, mergePollState, planPollRecovery,
  addTombstone: T.addTombstone, MARKER, STAGING };
