import { normalizeInstant } from '../lib/dates'
import {
  readOsmSnapshot,
  readTags,
  VERDICTS,
  type Restaurant,
  type Verdict,
  type Visit,
} from '../types/models'

/** Coerce a remote string to a known Verdict, guarding against corrupt/drifted remote data. */
function asVerdict(value: string | null | undefined): Verdict | null {
  return value && (VERDICTS as readonly string[]).includes(value) ? (value as Verdict) : null
}

// PocketBase record shapes. Two fields are renamed vs the local model:
//   local `updated`      -> remote `syncedAt`   (PB reserves `updated` as a system autodate field)
//   local `restaurantId` -> remote `restaurant` (PB relation)
// and `owner` is added on push (absent locally — no-account mode has no owner).

export interface RemoteRestaurant {
  id: string
  owner?: string
  name: string
  lat: number | null
  lng: number | null
  address?: string
  mapsUrl?: string
  cuisine?: string
  /** PocketBase `json` field: an empty one comes back as null. */
  tags?: unknown
  note?: string
  added?: string
  /** PocketBase `json` field: an empty one comes back as null. */
  osm?: unknown
  pending: boolean
  latestVerdict: string | null
  latestVisitDate: string | null
  visitCount: number
  syncedAt: string
  deleted: boolean
}

export interface RemoteVisit {
  id: string
  owner?: string
  restaurant: string
  /** PocketBase sends `''` for an empty text field: that is the stored form of "unknown". */
  date?: string
  verdict: string
  note?: string
  syncedAt: string
  deleted: boolean
}

export function restaurantToRemote(r: Restaurant, owner: string): RemoteRestaurant {
  return {
    id: r.id,
    owner,
    name: r.name,
    lat: r.lat,
    lng: r.lng,
    address: r.address,
    mapsUrl: r.mapsUrl,
    cuisine: r.cuisine,
    // Never omitted: the push is an update, and a dropped key would keep PocketBase's old tags.
    tags: r.tags ?? [],
    note: r.note,
    added: r.added,
    osm: r.osm,
    pending: r.pending,
    latestVerdict: r.latestVerdict,
    latestVisitDate: r.latestVisitDate,
    visitCount: r.visitCount,
    syncedAt: r.updated,
    deleted: r.deleted,
  }
}

export function restaurantFromRemote(r: RemoteRestaurant): Restaurant {
  return {
    id: r.id,
    name: r.name,
    lat: r.lat,
    lng: r.lng,
    address: r.address,
    mapsUrl: r.mapsUrl,
    cuisine: r.cuisine,
    tags: readTags(r.tags) ?? undefined,
    note: r.note,
    added: r.added ? normalizeInstant(r.added) : r.added,
    // A malformed row is treated as unmatched, like a drifted verdict is coerced (`asVerdict`).
    osm: readOsmSnapshot(r.osm) ?? undefined,
    pending: r.pending,
    latestVerdict: asVerdict(r.latestVerdict),
    // PocketBase stores a null text field as '', which an export would then refuse; the rollup
    // recompute after a pull rewrites it anyway, but not when the sync stops before that.
    latestVisitDate: r.latestVisitDate || null,
    visitCount: r.visitCount,
    updated: r.syncedAt ? normalizeInstant(r.syncedAt) : r.syncedAt,
    deleted: r.deleted,
  }
}

export function visitToRemote(v: Visit, owner: string): RemoteVisit {
  return {
    id: v.id,
    owner,
    restaurant: v.restaurantId,
    date: v.date ?? '',
    verdict: v.verdict,
    note: v.note,
    syncedAt: v.updated,
    deleted: v.deleted,
  }
}

export function visitFromRemote(v: RemoteVisit): Visit {
  return {
    id: v.id,
    restaurantId: v.restaurant,
    date: v.date ? v.date : null,
    verdict: asVerdict(v.verdict) ?? 'once_was_enough',
    note: v.note,
    updated: v.syncedAt ? normalizeInstant(v.syncedAt) : v.syncedAt,
    deleted: v.deleted,
  }
}
