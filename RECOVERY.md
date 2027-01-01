# Blob recovery (27 Dec 2026 suspension)

`lib/recovery.js` merges the newest pre-suspension week from Vercel Blob into
the current Cloudflare state, once. The daily cron calls `runBlobRecovery()`
(via `api/remind.js`).

## Conflict rule (Ben and commenters, 1 Jan 2027)

1. Current state (Cloudflare/D1, touched after the 27 Dec 2026 migration) wins
   every conflict. Old Blob data only fills gaps.
2. Anything deleted on the current side is not brought back (tombstones).
3. Recovered passkeys need a fresh login first (Dreamport only).
4. The plan is staged before any merge write.

## Which side wins

| Record | Rule |
|---|---|
| Voter names | Union, current spelling wins, capped |
| Required voters | Union, limited to listed voters |
| Owned games | Current entry wins; old fills missing links, device, date; old-only rows restored |
| Steam links | Current wins; old-only voters restored |
| Email subscriptions | Current wins by address; old-only addresses restored |
| Admin email, Dreamport admin link | Old only if current is empty |
| Requests | Current wins by id; only old `pending` requests restored |
| Language requests | Union, newest 50 |
| Passcode, permissions, notifications, Other toggle | Old only if current has no passcode |
| Votes, next-week draft | Only if the old week is the week being merged |

## Tombstones

`recoveryTombstones: [{kind, key, deletedAt}]` in weekly state. Carried across
rollover, unioned by kind and key, newest 500 kept. Recovery reads them from
every current week since 2026-12-27.

| Kind | Key | Recorded by |
|---|---|---|
| `ownedGame` | `voter\|game` | `api/owned-games.js` remove |
| `steamLink` | voter | `api/steam.js` unlink |
| `emailSubscription` | email | unsubscribe link, and every path in `vote.js` / `manage.js` that drops or renames a subscription |
| `request` | id | `api/request.js` cancel, `api/manage.js` delete |
| `voterName` | name | `api/manage.js` set-voter-names |

Names and emails are lower-cased. Tombstones hold removed email addresses, and
stay in the private state like the subscriptions themselves.

Not covered: deletions made before this code was deployed, deleted votes,
games dropped by a Steam import or re-link (`api/steam.js`), and alert
addresses removed from the notification list.

## Dry run, staging and resume

1. Validate old and current data. Any failure: loud error, zero writes.
2. Plan the merge from current state.
   `runBlobRecovery({ dryRun: true })` returns the decisions and counts here
   with zero writes. `provisional: true` means the current week is not stored
   yet, so the base is an estimate.
3. Write-once backups of old and current state.
4. Write `blob-recovery-staging-2026-12.json` (decisions, counts before and
   after, imported keys). If this fails, nothing is merged.
5. Merge into the current week, and next week if it exists. Read back and check
   that no record type has fewer rows than the commit wrote.
6. Write the done marker `blob-recovery-2026-12.json`.

A failure after step 3 leaves no marker. The next run overwrites the staging
record and merges again; the merge is idempotent. The staging record keeps
`status: "staged"` even after success: the marker is what says it finished.

## Tests

Fixtures only, with `CF_STATE_*` and `BLOB_*` unset:

    node ~/workspace/blob-recovery-merge-test/test.js
    node ~/workspace/blob-recovery-corrupt-test/test.js
    node ~/workspace/blob-recovery-dryrun-test/test.js
