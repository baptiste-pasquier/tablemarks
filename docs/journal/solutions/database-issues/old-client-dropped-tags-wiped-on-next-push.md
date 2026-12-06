---
title: A copy an old client pulled without tags wipes them everywhere once that device updates
date: 2026-10-25
category: database-issues
module: src/sync
problem_type: data_issue
component: database
severity: critical
related_components:
  - sync
applies_when:
  - Adding a synced field that a push always sends, even when it is absent locally
  - Relying on last-write-wins to deliver a new field to a device that ran an older build
tags:
  - indexeddb
  - upgrade
  - last-write-wins
  - cuisine-tags
  - pwa-update-prompt
---

# A copy an old client pulled without tags wipes them everywhere once that device updates

Cuisine tags made `restaurantToRemote` send `tags` on every push, as `[]` when the local list is
absent, so a push can clear the stored value. A device still on the previous build stores a
pulled record without its tags. Once it updates, nothing brings them back, and its first edit of
that place sends `tags: []` and clears them in PocketBase for every device. The fix restores them
on the pull, in `fullSync`.

Found in the final review of the cuisine-tags branch, before merge; no user data was affected.
Same mechanism as
[`old-client-empty-visit-date-poisons-export.md`](old-client-empty-visit-date-poisons-export.md).

## How the tags get lost

1. The PWA registers with `registerType: 'prompt'` (`vite.config.ts`), so a device keeps running
   and syncing the old build until its user accepts the update.
2. Another device tags a place and pushes it. PocketBase stores `tags` with that `updated`.
3. The old build pulls the row. Its `restaurantFromRemote` does not know `tags`, so IndexedDB holds
   the record with the same `updated` and no tags. (An edit made on the old build lands there too:
   its push omits the key, PocketBase keeps the tags, and the local copy still has none.)
4. The device updates. `reconcile` (`src/sync/reconcile.ts`) treats equal `updated` as a no-op,
   so the remote tags are never written locally.
5. The next edit of that place on this device (a note, the category, an OSM refresh) bumps
   `updated` and pushes `tags: []`. Last-write-wins carries the empty list to every device.

## Fix

`fullSync` (`src/sync/syncEngine.ts`, `restoreDroppedTags`) checks each no-op pair: when the local
record has no tags and the remote one has some, it writes the remote tags into the local record
in the same transaction as the `syncedUpdated` stamp. No `updated` bump and nothing pushed: equal
`updated` is the same version, so the difference can only come from a build that ignored the
field. The write is skipped if a local edit landed since the snapshot, like the pull-write. It
emits a store change after the write commits.

The repair runs on the pull rather than in an IndexedDB upgrade, unlike the empty visit date:
the local store cannot tell a dropped tag list from one that was never set, and only the remote
row can.

Tests: `src/sync/syncEngine.test.ts` covers the restore (tags back, `updated` unchanged, nothing
pushed) and the two cases left alone (tags only locally, tags on both sides).

## Rule

When a push starts sending a field it used to omit, assume older clients have already stored
records without it, and that last-write-wins will never deliver it, because the record's
`updated` did not change. Before such a push can run, fill the field from the remote copy of the
same version.
