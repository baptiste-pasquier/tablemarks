import type { Restaurant, Visit } from '../types/models'
import { allRestaurantsForSync, mutateRestaurant, markRestaurantSynced } from '../data/restaurants'
import { allVisitsForSync, putVisitRaw, markVisitSynced } from '../data/visits'
import { recomputeRollup } from '../data/rollup'
import { emitStoreChange } from '../data/events'
import { reconcile } from './reconcile'

/**
 * Remote storage seam. The local IndexedDB store is the durable outbox — offline writes
 * land there and `fullSync` flushes local winners on the next connection, so a reload
 * mid-pending never drops a write. `fullSync` is decoupled from PocketBase via this
 * interface so its reconcile-and-flush logic is testable without a live backend.
 */
export interface RemoteStore {
  listRestaurants(): Promise<Restaurant[]>
  listVisits(): Promise<Visit[]>
  pushRestaurant(r: Restaurant): Promise<void>
  pushVisit(v: Visit): Promise<void>
}

export interface SyncOutcome {
  restaurantsWritten: number
  restaurantsPushed: number
  visitsWritten: number
  visitsPushed: number
}

/** Pull remote, reconcile by last-write-wins, write remote winners locally, push local winners. */
export async function fullSync(remote: RemoteStore): Promise<SyncOutcome> {
  const [localR, remoteR] = await Promise.all([allRestaurantsForSync(), remote.listRestaurants()])
  const r = reconcile(localR, remoteR)
  // The local snapshot `reconcile` actually compared against, per id — used below to detect a
  // local edit that raced this pull between the snapshot read and the write.
  const localSnapshotById = new Map(localR.map((rec) => [rec.id, rec]))
  // Recompute the rollup for every restaurant whose row OR visits we wrote. A pulled row wins LWW
  // carrying the peer's serialized rollup; the rollup is a local-derived cache, never trusted from
  // outside, so re-derive it from this device's visits. Keying only on written visits would leave a
  // pulled row with a stale foreign rollup (the same bug fixed on the import path).
  const affected = new Set<string>()
  // Counts pulled rows actually persisted below — distinct from r.toWriteLocal.length, which is
  // only what reconcile proposed to write (see the conditional-write comment below).
  let restaurantsWrittenCount = 0
  for (const rec of r.toWriteLocal) {
    const snapshotUpdated = localSnapshotById.get(rec.id)?.updated
    // Single-transaction conditional write (mutateRestaurant): only apply the pulled row if the
    // record's `updated` still matches the snapshot `reconcile` read it against — otherwise a
    // local edit landed between the reconcile snapshot and this write, and applying the pull here
    // would silently clobber that newer local edit. No-op in that case (return unchanged); the
    // local edit's own emitLocalChange() will trigger the next sync cycle to re-reconcile.
    // Stamp synced in the same write as the pull — markRestaurantSynced afterward would be a
    // redundant read-modify-write and a second store-change emit for a record already in hand.
    const result = await mutateRestaurant(
      rec.id,
      (current) =>
        current?.updated !== snapshotUpdated ? undefined : { ...rec, syncedUpdated: rec.updated },
      'store',
    )
    if (result) {
      affected.add(rec.id)
      restaurantsWrittenCount++
    }
  }
  for (const rec of r.toPush) {
    await remote.pushRestaurant(rec)
    await markRestaurantSynced(rec.id, rec.updated)
  }
  // Pairs already in agreement (Fix 1): never written or pushed, so the loops above never touch
  // them — without this, a record synced before `syncedUpdated` existed reads as pending forever.
  await markUnchangedRestaurantsSynced(r.noop, remoteR)

  const [localV, remoteV] = await Promise.all([allVisitsForSync(), remote.listVisits()])
  const v = reconcile(localV, remoteV)
  await applyVisitReconciliation(v, remote, affected)

  for (const restaurantId of affected) await recomputeRollup(restaurantId)
  if (affected.size > 0) emitStoreChange()

  return {
    restaurantsWritten: restaurantsWrittenCount,
    restaurantsPushed: r.toPush.length,
    visitsWritten: v.toWriteLocal.length,
    visitsPushed: v.toPush.length,
  }
}

async function applyVisitReconciliation(
  result: ReturnType<typeof reconcile<Visit>>,
  remote: RemoteStore,
  affected: Set<string>,
): Promise<void> {
  for (const rec of result.toWriteLocal) {
    await putVisitRaw({ ...rec, syncedUpdated: rec.updated })
    affected.add(rec.restaurantId)
  }
  for (const rec of result.toPush) {
    await remote.pushVisit(rec)
    await markVisitSynced(rec.id, rec.updated)
  }
  for (const rec of result.noop) {
    if (rec.syncedUpdated !== rec.updated) await markVisitSynced(rec.id, rec.updated)
  }
}

async function markUnchangedRestaurantsSynced(
  local: Restaurant[],
  remote: Restaurant[],
): Promise<void> {
  const remoteTagsById = new Map(remote.map((rec) => [rec.id, rec.tags]))
  for (const rec of local) {
    // Equal versions with tags only remotely were dropped by an older build.
    const remoteTags = remoteTagsById.get(rec.id)
    if (!rec.tags && remoteTags?.length) await restoreDroppedTags(rec.id, rec.updated, remoteTags)
    else if (rec.syncedUpdated !== rec.updated) await markRestaurantSynced(rec.id, rec.updated)
  }
}

/**
 * Writes back the tags an older client dropped, stamped synced in the same write, with no
 * `updated` bump: a repair of this version, not an edit. Skipped if a local edit landed since.
 */
async function restoreDroppedTags(id: string, updated: string, tags: string[]): Promise<void> {
  await mutateRestaurant(
    id,
    (current) =>
      current?.updated === updated && !current.tags
        ? { ...current, tags, syncedUpdated: updated }
        : undefined,
    'store',
  )
}
