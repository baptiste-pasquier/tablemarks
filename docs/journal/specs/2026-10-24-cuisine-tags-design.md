---
title: Cuisine Tags - Design
type: design
date: 2026-10-24
topic: cuisine-tags
status: approved
---

# Cuisine Tags - Design

## Goal

Let a place carry secondary categories ("tags") beside its one main category, drawn from the same
categories, so a pizzeria filed under _Pizza_ and tagged _Italian_ shows up when the user filters
on _Italian_.

## Decisions

| Question | Answer |
|---|---|
| What can a tag be? | **Anything the main category can be**: a curated key, a custom name already in use, or a new one typed under "Other…" |
| How is it stored? | **A new optional `tags: string[]`** beside `cuisine`, which keeps its meaning |
| What does a tag change? | **The cuisine filter and chip ranking only.** Color, emoji, marker and avatar stay the main category's |
| Where is it edited? | **In the place's detail only**, under the category picker |
| Where else is it shown? | **On the list tile**, after the main category, comma-separated: `Pizza, Italian, Bar` |

Rejected representation: replacing `cuisine` with `cuisines: string[]` (first is main) rewrites
every stored record locally and remotely and every reader of `cuisine` (tone, emoji, marker,
picker, OSM suggestion, export), for no visible gain.

Out of scope: suggesting tags from OSM's multi-valued `cuisine` tag (`pizza;italian`), tags in the
map marker tooltip, and tags in the add-place form (the detail opens right after a place is added).

## 1. Model and invariants

**Type** (`src/types/models.ts`). `Restaurant.tags?: string[]`. Each value is stored the way
`cuisine` is: the curated key (`italian`), or the custom name as typed (`storedCuisine`).
`RestaurantInput`, `RestaurantPatch` and `createRestaurant` in `src/data/restaurants.ts` carry it.

**Invariants**, kept by one pure helper, `cuisinePatch(current, next)` in
`src/features/facets/cuisineTags.ts`, that returns the `{ cuisine, tags }` patch for any change to
either field:

- no tag resolves (`resolveCuisine`) to the main category's key, and no two tags resolve to the
  same key; the first occurrence wins and order is kept;
- an empty list is stored as absent (`tags: undefined`), never `[]`;
- setting the main category to a value one of the tags resolves to drops that tag;
- clearing the main category while tags exist promotes the first tag to main, so a place is never
  uncategorized with tags.

Every write of `cuisine` or `tags` from the interface goes through it: the detail's category
picker, its tag editor, and the OSM enrichment's "only an uncategorized place takes OSM's
category" write in `src/features/places/useOsmEnrichment.ts`.

**Readers tolerate a record that breaks them** (written by a device not yet updated, or imported):
they resolve and deduplicate tags by key themselves, ignore a tag equal to the main category, and
treat a place with tags but no main category as uncategorized for display and for the
_Uncategorized_ chip, while its tags still match the filter.

**IndexedDB.** No version bump: no index covers `tags`.

## 2. Filter and ranking

**Matching** (`src/features/facets/filter.ts`). A place's cuisine keys become the set of its main
category's key and its tags' keys. `matches` passes the cuisine facet when any of them is selected.
`UNCATEGORIZED` keeps its meaning: no main category. AND across facets and OR within one are
unchanged.

**Ranking** (`src/features/facets/cuisineRanking.ts`). `rankCuisines` counts a place once per
distinct key among its main category and tags, so a category used only as a tag gets a filter chip
and ranks by how many places carry it either way. The category picker reads the same ranking, so
a tag-only category is offered among the used ones. `useRankedCuisines` and its callers take
`Pick<Restaurant, 'cuisine' | 'tags'>`.

One helper, `cuisineKeysOf(r)` beside `resolveCuisine`, returns those distinct keys; filter and
ranking both read it.

## 3. Interface

**Detail** (`src/features/visits/PlaceInfo.tsx`). Under the `CuisinePicker`, a `TagEditor`
(`src/features/facets/TagEditor.tsx`) renders only while the place has a main category:

- an `Eyebrow` "Also" / "Aussi", then one removable `ToggleChip` (`pill`, tinted with
  `cuisinePillTokens` of the tag) per tag, its ✕ labelled `tagEditor.removeAria`;
- an "Add" chip opens the same option list the category picker shows (top eight, "show more",
  "Other…"), minus the main category and the current tags; a pick appends the tag and closes the
  list;
- every change saves at once through the detail's existing `save`, so a rejected write shows the
  existing `visitDetail.errorSave` alert.

The option list and its "Other…" field are lifted out of `CuisinePicker` into a shared component
(`CuisineOptions`) that both render, rather than copied: `useCuisinePicker` already owns the
open/expanded/typing state and is reused as is, with the tag editor passing an `onChange` that
appends.

**List tile** (`src/features/RestaurantList.tsx`). The category line reads
`Pizza, Italian, Bar`: the main category's label in its color as today, then `, ` and each tag's
label (`cuisineLabel`) in `text-gray-600`, all in the one truncating span, so a long line ends in
an ellipsis before the visit count and distance. A place without tags renders as today.

**i18n.** New keys in `en` and `fr`:

| Key | en | fr |
|---|---|---|
| `tagEditor.label` | Also | Aussi |
| `tagEditor.add` | Add | Ajouter |
| `tagEditor.groupAria` | Other categories | Autres catégories |
| `tagEditor.removeAria` | Remove _name_ | Retirer _name_ |

`removeAria` interpolates the tag's label as i18next's `name` variable.

## 4. Sync and export

**PocketBase.** A new timestamped migration in `pocketbase/pb_migrations/` adds
`restaurants.tags` as a `JSONField` (`required: false`, `maxSize: 2048`), like
`1790380000_restaurant_osm_field.js`. The owner-scoped rules already cover it. The down migration
removes it.

**Mappers** (`src/sync/mappers.ts`). `restaurantToRemote` sends `tags`; `restaurantFromRemote`
reads it through `readTags(x)`: an array of non-empty strings, else absent. An empty remote field
(`null`, `[]`) reads as absent.

**Export and import** (`src/sync/portability/schema.ts`). `EXPORT_SCHEMA_VERSION` goes to **3**,
so an app still on v2 refuses a file with tags (`schema_too_new`) instead of silently dropping
them. `asRestaurant` accepts `tags` absent, or an array of strings; any other shape is
`malformed_restaurant`. A v2 file is valid v3 as is, so `migrateToCurrent` gains no step.

**Devices not yet updated** pull a record with tags and ignore the field; a later push from them
omits it, and PocketBase keeps the stored value. Their category changes bypass `cuisinePatch`,
which section 1's tolerant readers absorb. Accepted, not handled: single-user app, transient.

**Amendment (2026-10-25).** Once such a device updates, its copy keeps no tags at the same
`updated` and its next push would clear them, so a sync restores the remote tags on an equal
`updated` (`docs/journal/solutions/database-issues/old-client-dropped-tags-wiped-on-next-push.md`).

## 5. Testing

Unit and component tests, written first:

- `src/features/facets/cuisineTags.test.ts`: dedupe by key across languages and case; a tag equal
  to the main category is dropped; setting main to a tag's value drops it; clearing main promotes
  the first tag; an emptied list is `undefined`.
- `src/features/facets/filter.test.ts`: a place matches through a tag; through main or tag
  without double counting; `UNCATEGORIZED` ignores tags; tags with no main category still match.
- `src/features/facets/cuisineRanking.test.ts`: a tag-only category is ranked; a place carrying a
  key as main and tag counts once.
- `src/sync/mappers.test.ts`: tags round-trip; `null`, `[]` and malformed values read as absent.
- `src/sync/portability/import.test.ts`: a v3 file with tags is accepted; a v2 file still is;
  `tags: 'italian'` and `tags: [1]` are refused; export → import round-trips tags.
- `src/features/facets/TagEditor.test.tsx`: add a curated tag, add a typed one, remove one; the
  main category and current tags are not offered.
- `src/features/visits/RestaurantDetail.test.tsx`: the editor is hidden without a category;
  clearing the category promotes the first tag.
- `src/features/RestaurantList.test.tsx`: the tile reads `Pizza, Italian`.

No new Playwright journey: the component tests cover the flow in the DOM.

## 6. Documentation

| File | Change |
|---|---|
| `docs/reference/data-model.md` | `tags?` on Restaurant, its invariants and its JSON mapping; export v3 |
| `docs/explanation/architecture.md` | Faceted cuisine filtering matches tags, if it states the rule |
| `pocketbase/README.md` | The `tags` field |
| `CONCEPTS.md` | "Tag" under Cuisine; the Cuisine entry no longer says "single" without qualification |
| `README.md` | One line on the feature |
