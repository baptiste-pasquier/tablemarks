import { resolveCuisine } from './cuisineCatalog'
import { cuisineKeysOf } from './cuisineTags'
import { statusOf, type RestaurantStatus, type Verdict } from '../../types/models'
import type { Restaurant } from '../../types/models'

/** Sentinel cuisine value for the "no cuisine" chip — distinct from any real cuisine name. */
export const UNCATEGORIZED = '__uncategorized__'

/**
 * Selected values per facet. Semantics: AND across facets, OR within a facet.
 * An empty set imposes no constraint (matches every place on that facet).
 */
export interface FacetFilter {
  /** Category keys (see resolveCuisine), plus the UNCATEGORIZED sentinel — normalized for O(1) matching. */
  cuisines: ReadonlySet<string>
  statuses: ReadonlySet<RestaurantStatus>
  verdicts: ReadonlySet<Verdict>
}

export function emptyFilter(): FacetFilter {
  return { cuisines: new Set(), statuses: new Set(), verdicts: new Set() }
}

export function isEmptyFilter(f: FacetFilter): boolean {
  return f.cuisines.size === 0 && f.statuses.size === 0 && f.verdicts.size === 0
}

/** Total number of active selections across all facets — drives the mobile "Filtres · N" pill badge. */
export function activeFilterCount(f: FacetFilter): number {
  return f.cuisines.size + f.statuses.size + f.verdicts.size
}

/** The cuisine facet: any of the place's category keys is selected, or "no category" is. */
function matchesCuisine(r: Restaurant, selected: ReadonlySet<string>): boolean {
  if (selected.has(UNCATEGORIZED) && resolveCuisine(r.cuisine) === null) return true
  return cuisineKeysOf(r).some((key) => selected.has(key))
}

/** Pure facet predicate: AND across facets, OR within each (empty facet = no constraint). */
export function matches(r: Restaurant, f: FacetFilter): boolean {
  // A place's keys (main category first, then its tags) and the stored set are both resolved
  // category keys (see `resolveCuisine`), so each lookup is O(1) and folds case, accents and
  // translated names. UNCATEGORIZED means no main category, whatever the tags.
  if (f.cuisines.size > 0 && !matchesCuisine(r, f.cuisines)) return false
  if (f.statuses.size > 0 && !f.statuses.has(statusOf(r))) return false
  if (f.verdicts.size > 0 && (!r.latestVerdict || !f.verdicts.has(r.latestVerdict))) return false
  return true
}

/** Return a new set with `value` toggled — keeps facet state immutable for React. */
export function withToggled<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}
