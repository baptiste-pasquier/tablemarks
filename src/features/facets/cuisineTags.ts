import type { RestaurantPatch } from '../../data/restaurants'
import { resolveCuisine } from './cuisineCatalog'

export type CategorySource = { cuisine?: string | null; tags?: readonly string[] }
export type CategoryPatch = Pick<RestaurantPatch, 'cuisine' | 'tags'>

/** The tags to show or edit: trimmed, resolvable, distinct by key, and never the main category. */
export function tagValues(r: CategorySource): string[] {
  const seen = new Set<string>()
  const main = resolveCuisine(r.cuisine)
  if (main) seen.add(main.key)
  const values: string[] = []
  for (const tag of r.tags ?? []) {
    const value = tag.trim()
    const resolved = resolveCuisine(value)
    if (!resolved || seen.has(resolved.key)) continue
    seen.add(resolved.key)
    values.push(value)
  }
  return values
}

/** The main category's key (when it resolves), then each tag's key. */
export function cuisineKeysOf(r: CategorySource): string[] {
  const main = resolveCuisine(r.cuisine)
  const keys = tagValues(r).map((tag) => resolveCuisine(tag)?.key ?? '')
  return main ? [main.key, ...keys] : keys
}

/**
 * The one writer of the category pair: applies `change` over `current`, promotes the first tag when
 * the main category is empty, and returns both keys so an `undefined` clears the stored field.
 */
export function cuisinePatch(current: CategorySource, change: CategoryPatch): CategoryPatch {
  const merged: CategorySource = {
    cuisine: 'cuisine' in change ? change.cuisine : current.cuisine,
    tags: 'tags' in change ? change.tags : current.tags,
  }
  let cuisine = merged.cuisine ?? undefined
  let tags = tagValues(merged)
  if (!resolveCuisine(cuisine) && tags.length > 0) {
    cuisine = tags[0]
    tags = tags.slice(1)
  }
  return { cuisine, tags: tags.length > 0 ? tags : undefined }
}
