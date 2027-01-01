"use strict";
/* Deletion markers for the one-time Blob recovery merge (see
   RECOVERY.md). Something deleted on the current side after the 27 Dec
   2026 migration must not come back from the old Blob copy, so live
   delete paths record {kind, key, deletedAt} in
   state.recoveryTombstones and the merge skips matching old items.
   Kinds and keys: ownedGame "voter|game", steamLink voter,
   emailSubscription email, request id (case kept), voterName name.
   Names and emails are lower-cased.
   No requires: lib/state.js and lib/recovery.js both use this. */
const CAP = 500;
const lower = (v) => String(v || "").trim().toLowerCase();
const identity = (t) => JSON.stringify([t.kind, t.key]);

// Union of any number of lists, one entry per kind+key, newest CAP kept.
function unionTombstones(...lists) {
  const seen = new Map();
  for (const list of lists) {
    for (const t of Array.isArray(list) ? list : []) {
      if (!t || typeof t.kind !== "string" || typeof t.key !== "string" || !t.key) continue;
      const prev = seen.get(identity(t));
      if (!prev || String(t.deletedAt || "") > prev.deletedAt)
        seen.set(identity(t), { kind: t.kind, key: t.key, deletedAt: String(t.deletedAt || "") });
    }
  }
  const out = [...seen.values()];
  if (out.length <= CAP) return out;
  return out.sort((a, b) => a.deletedAt.localeCompare(b.deletedAt)).slice(-CAP);
}
function tombstoneKey(kind, key) {
  if (kind === "request") return String(key || "");
  return String(key || "").split("|").map(lower).join("|");
}
function addTombstone(state, kind, key) {
  const k = tombstoneKey(kind, key);
  if (!k) return state;
  state.recoveryTombstones = unionTombstones(state.recoveryTombstones,
    [{ kind, key: k, deletedAt: new Date().toISOString() }]);
  return state;
}
function tombstoneLookup(list) {
  const set = new Set(unionTombstones(list).map(identity));
  return (kind, key) => set.has(identity({ kind, key: tombstoneKey(kind, key) }));
}
/* Wrap a state mutator so any email address it drops (unsubscribe,
   rename, delete vote) is tombstoned in the same write. */
function trackEmailRemovals(mutate) {
  return (state) => {
    const before = Array.isArray(state.emailSubscriptions) ? state.emailSubscriptions : [];
    mutate(state);
    const left = new Set((state.emailSubscriptions || []).map((s) => lower(s && s.email)));
    for (const sub of before)
      if (sub && sub.email && !left.has(lower(sub.email)))
        addTombstone(state, "emailSubscription", sub.email);
  };
}

module.exports = { CAP, unionTombstones, addTombstone, tombstoneLookup, trackEmailRemovals };
