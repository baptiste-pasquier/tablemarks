---
title: Cuisine Tags - Plan
type: feat
date: 2026-10-24
topic: cuisine-tags
status: ready
---

# Cuisine Tags Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a place carry secondary categories ("tags") beside its main category, matched by the
cuisine filter and shown on the list tile.

**Architecture:** A new optional `Restaurant.tags: string[]` beside `cuisine`. One module,
`src/features/facets/cuisineTags.ts`, owns the invariants (`cuisinePatch`) and the reading
(`tagValues`, `cuisineKeysOf`); filter, ranking, tile and editor all go through it. Sync adds a
PocketBase JSON field and bumps the export format to v3.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, i18next, PocketBase JS migrations.

**Spec:** `docs/journal/specs/2026-10-24-cuisine-tags-design.md`

## Global Constraints

- Node 24: prefix commands with `PATH=/opt/homebrew/opt/node@24/bin:$PATH` (Node 26 breaks jsdom).
- A tag is stored like `cuisine`: the curated key, or the custom name as typed (`storedCuisine`).
- An empty tag list is stored locally as absent (`tags: undefined`), never `[]`.
- Color, emoji, marker and avatar stay the main category's; tags change only the cuisine filter,
  the ranking and the tile's text.
- `UNCATEGORIZED` means "no main category", whatever the tags.
- `en` and `fr` carry the same keys; no user-facing literal in a component.
- Size limits: 300 lines per module, 250 per component, 60 per function.
- Commits: conventional prefix, no AI attribution footer.

## Review Focus

- A tag written in another language or case than the main category ("Italien" vs `italian`) is
  the same category: dropped, never shown twice. → Task 1 tests.
- Removing the last tag must reach PocketBase: a field sent as `undefined` is omitted from the
  PATCH body and PocketBase keeps the old value, so `restaurantToRemote` sends `[]`. → Task 3 test.
- A remote or imported `tags` that is not an array of strings (`"italian"`, `[1]`, `null`) never
  crashes a reader: remote reads as absent, import is refused. → Task 3 tests.
- Typing a name in "Other…", leaving the field (which saves the draft), then pressing "Add" adds
  the tag once. → Task 5 test.
- A place saved before this feature (no `tags`) filters, ranks and renders exactly as today.
  → Tasks 2 and 6 tests.

---

### Task 1: Model and tag invariants

**Files:**
- Modify: `src/types/models.ts` (`Restaurant`), `src/data/restaurants.ts` (`RestaurantInput`,
  `RestaurantPatch`, `createRestaurant`)
- Create: `src/features/facets/cuisineTags.ts`
- Test: `src/features/facets/cuisineTags.test.ts`, `src/data/restaurants.test.ts`

**Interfaces:**
- Produces:
  - `Restaurant.tags?: string[]`; `'tags'` added to `RestaurantPatch`'s picked keys and
    `tags?: string[]` to `RestaurantInput`, copied by `createRestaurant`.
  - `type CategorySource = { cuisine?: string | null; tags?: readonly string[] }`
  - `type CategoryPatch = Pick<RestaurantPatch, 'cuisine' | 'tags'>`
  - `tagValues(r: CategorySource): string[]` — the tags to show/edit: trimmed, resolvable
    (`resolveCuisine`), distinct by resolved key (first wins, order kept), none resolving to the
    main category's key.
  - `cuisineKeysOf(r: CategorySource): string[]` — the main category's key (if it resolves),
    then each of `tagValues(r)`'s keys.
  - `cuisinePatch(current: CategorySource, change: CategoryPatch): CategoryPatch` — merges
    `change` over `current` (a key present in `change` wins even when `undefined`), then: if the
    main category does not resolve and tags remain, the first of `tagValues` becomes `cuisine`;
    `tags` is `tagValues` of the result, or `undefined` when empty. Always returns both keys.

- [ ] **Step 1: Write the failing tests** in `cuisineTags.test.ts`:
  - `tagValues({ cuisine: 'italian', tags: ['Italien', 'pizza', 'Pizza', ' ', 'Bao'] })` →
    `['pizza', 'Bao']`
  - `tagValues({ cuisine: 'Bao bar', tags: ['bao BAR', 'thai'] })` → `['thai']`
  - `cuisineKeysOf({ cuisine: 'pizza', tags: ['Italien'] })` → `['pizza', 'italian']`;
    `cuisineKeysOf({})` → `[]`
  - `cuisinePatch({ cuisine: 'pizza', tags: ['italian'] }, { cuisine: 'italian' })` →
    `{ cuisine: 'italian', tags: undefined }`
  - `cuisinePatch({ cuisine: 'pizza', tags: ['italian', 'bar'] }, { cuisine: undefined })` →
    `{ cuisine: 'italian', tags: ['bar'] }`
  - `cuisinePatch({ cuisine: 'pizza', tags: ['italian'] }, { cuisine: undefined })` →
    `{ cuisine: 'italian', tags: undefined }`
  - `cuisinePatch({ cuisine: 'pizza', tags: ['italian'] }, { tags: [] })` →
    `{ cuisine: 'pizza', tags: undefined }`
  - `cuisinePatch({ cuisine: 'pizza' }, { tags: ['italian', 'Italien'] })` →
    `{ cuisine: 'pizza', tags: ['italian'] }`

  In `restaurants.test.ts`: `createRestaurant({ name: 'A', tags: ['italian'] })` stores
  `tags: ['italian']`; `updateRestaurant(id, { tags: undefined })` reads back with no tags.

- [ ] **Step 2: Run to verify they fail**
  Run: `npx vitest run src/features/facets/cuisineTags.test.ts src/data/restaurants.test.ts`
  Expected: FAIL — module `./cuisineTags` not found, `tags` not stored.

- [ ] **Step 3: Implement** the type changes and `cuisineTags.ts` per the Interfaces block. JSDoc
  on `Restaurant.tags` states the invariants in one sentence and points to `cuisinePatch`.

- [ ] **Step 4: Run to verify they pass**, then `npm run type-check`. Expected: PASS, no errors.

- [ ] **Step 5: Commit** — `feat(facets): model cuisine tags and their invariants`

### Task 2: Filter and ranking read tags

**Files:**
- Modify: `src/features/facets/filter.ts`, `src/features/facets/cuisineRanking.ts`,
  `src/features/facets/useRankedCuisines.ts`
- Test: `src/features/facets/filter.test.ts`, `src/features/facets/cuisineRanking.test.ts`

**Interfaces:**
- Consumes: `cuisineKeysOf`, `tagValues`, `CategorySource` (Task 1).
- Produces: `rankCuisines(restaurants: ReadonlyArray<CategorySource>, …)` and
  `useRankedCuisines(restaurants: ReadonlyArray<CategorySource>, …)` — same other parameters.

- [ ] **Step 1: Write the failing tests.**
  `filter.test.ts`:
  - a place `{ cuisine: 'pizza', tags: ['italian'] }` matches `cuisines: {'italian'}` and
    `{'pizza'}`, not `{'thai'}`;
  - a place `{ tags: ['italian'] }` (no main) matches `{UNCATEGORIZED}` and `{'italian'}`;
  - a place `{ cuisine: 'pizza', tags: ['italian'] }` does not match `{UNCATEGORIZED}`;
  - a place with no `tags` field behaves as before (existing tests stay green).

  `cuisineRanking.test.ts`:
  - places `[{cuisine:'pizza', tags:['italian']}, {cuisine:'italian'}]` rank `italian` (count 2)
    before `pizza` (count 1);
  - `{cuisine:'italian', tags:['Italien']}` counts `italian` once;
  - a tag-only custom name ranks with `value` as first seen.

- [ ] **Step 2: Run to verify they fail**
  Run: `npx vitest run src/features/facets/filter.test.ts src/features/facets/cuisineRanking.test.ts`
  Expected: FAIL on the tag cases.

- [ ] **Step 3: Implement.** `matches`: the cuisine facet passes when `filter.cuisines` has any of
  `cuisineKeysOf(r)`, or has `UNCATEGORIZED` and `resolveCuisine(r.cuisine)` is null; replace
  `cuisineKey` and update the comment above the lookup. `rankCuisines`: iterate
  `[r.cuisine, ...tagValues(r)]` per place, skipping a key already counted for that place; the
  `value`/`label` derivation is unchanged. Widen the two parameter types.

- [ ] **Step 4: Run** the two test files plus `src/features/facets/FilterBar.test.tsx`, then
  `npm run type-check`. Expected: PASS.

- [ ] **Step 5: Commit** — `feat(facets): match and rank places by their tags`

### Task 3: Sync and export carry tags

**Files:**
- Create: `pocketbase/pb_migrations/1793000000_restaurant_tags_field.js`
- Modify: `src/types/models.ts` (add `readTags`), `src/sync/mappers.ts`,
  `src/sync/portability/schema.ts`
- Test: `src/sync/mappers.test.ts`, `src/sync/portability/import.test.ts`,
  `src/sync/portability/export.test.ts`
- Docs: `docs/reference/data-model.md`, `pocketbase/README.md`

**Interfaces:**
- Produces: `readTags(x: unknown): string[] | undefined | null` in `models.ts`, beside
  `readOsmSnapshot` — `null`/`undefined`/`[]` → `undefined`; an array whose every item is a
  non-empty string → a copy; anything else → `null` (malformed).
  `RemoteRestaurant.tags?: unknown`. `EXPORT_SCHEMA_VERSION = 3`.

- [ ] **Step 1: Write the failing tests.**
  `mappers.test.ts`: `restaurantToRemote` of a place with `tags: ['italian']` sends
  `['italian']`; of a place without tags sends `tags: []`; `restaurantFromRemote` reads
  `['italian']` back, and `null`, `[]`, `'italian'`, `[1]` as `tags: undefined`.
  `import.test.ts`: a v3 file with `tags: ['italian']` imports them; a v2 file without tags
  imports; `tags: 'italian'` and `tags: [1]` are refused with `malformed_restaurant`; a v4 file
  is `schema_too_new`. `export.test.ts`: the envelope says `schemaVersion: 3`; export → import
  round-trips `tags`.

- [ ] **Step 2: Run to verify they fail**
  Run: `npx vitest run src/sync/mappers.test.ts src/sync/portability`
  Expected: FAIL on the tag and version cases.

- [ ] **Step 3: Implement.** Migration modelled on `1790380000_restaurant_osm_field.js`:
  `new JSONField({ name: 'tags', required: false, maxSize: 2048 })`, down removes it, header
  comment says why JSON (a list, no fixed values). Mappers: `tags: r.tags ?? []` out (comment: an
  omitted key would leave PocketBase's old value), `readTags(r.tags) ?? undefined` in. Schema:
  bump the version and its doc comment (`v3: a restaurant may carry tags`), `asRestaurant`
  refuses `readTags(r.tags) === null` and copies the result.

- [ ] **Step 4: Run** the tests above, `npm run type-check`, and apply the migration on the local
  backend: `./pocketbase/pocketbase migrate up --dir=pocketbase/pb_data
  --migrationsDir=pocketbase/pb_migrations`. Expected: PASS; migration reports `Applied
  1793000000_restaurant_tags_field.js`.

- [ ] **Step 5: Update docs.** `data-model.md`: `tags?` line in the Restaurant block, a short
  "Tags" subsection (stored form, the four invariants, `[]` on the wire, empty reads absent), and
  export v3. `pocketbase/README.md`: the `tags` field. Run `npm run check:docs`.

- [ ] **Step 6: Commit** — `feat(sync): sync and export cuisine tags`

### Task 4: Extract the option list from the category picker

A pure refactor so the tag editor can reuse the list; behaviour does not change.

**Files:**
- Create: `src/features/facets/CuisineOptions.tsx`
- Modify: `src/features/facets/CuisinePicker.tsx`
- Test: `src/features/facets/CuisinePicker.test.tsx` (unchanged, must stay green)

**Interfaces:**
- Produces: `CuisineOptions({ id, label, picker }: { id: string; label: string; picker:
  ReturnType<typeof useCuisinePicker> })` — renders the `role="group"` block of
  `CuisinePicker.tsx` (chips, "show more", "Other…" field) exactly as today, reading everything
  from `picker`.

- [ ] **Step 1: Move** the `{open && (<div ref={groupRef} …>…</div>)}` body into
  `CuisineOptions`; `CuisinePicker` renders `{open && <CuisineOptions id={optionsId}
  label={t('cuisinePicker.optionsAria')} picker={picker} />}`.

- [ ] **Step 2: Run** `npx vitest run src/features/facets/CuisinePicker.test.tsx
  src/features/capture src/features/visits/RestaurantDetail.test.tsx`. Expected: PASS, no test
  edited.

- [ ] **Step 3: Commit** — `refactor(facets): extract the category option list`

### Task 5: Tag editor in the detail

**Files:**
- Create: `src/features/facets/TagEditor.tsx`
- Modify: `src/features/visits/PlaceInfo.tsx`, `src/features/visits/RestaurantDetail.tsx`,
  `src/features/places/useOsmEnrichment.ts`, `src/i18n/locales/en/translation.json`,
  `src/i18n/locales/fr/translation.json`
- Test: `src/features/facets/TagEditor.test.tsx`, `src/features/visits/RestaurantDetail.test.tsx`,
  the existing `useOsmEnrichment` test

**Interfaces:**
- Consumes: `tagValues`, `cuisinePatch`, `CategoryPatch` (Task 1); `CuisineOptions`,
  `useCuisinePicker` (Task 4).
- Produces:
  - `TagEditor({ restaurant, options, onChange }: { restaurant: CategorySource; options:
    readonly RankedCuisine[]; onChange: (tags: string[]) => void })`.
  - `PlaceInfo`'s `onCuisineChange` becomes `onCategoriesChange: (patch: CategoryPatch) => void`;
    `RestaurantDetail` passes `(patch) => save(patch)`.
  - i18n keys `tagEditor.label` (Also / Aussi), `tagEditor.add` (Add / Ajouter),
    `tagEditor.groupAria` (Other categories / Autres catégories), `tagEditor.removeAria`
    (`Remove` + the label as `name` / `Retirer` + `name`).

- [ ] **Step 1: Write the failing tests.**
  `TagEditor.test.tsx` (main `pizza`, tags `['italian']`):
  - shows an "Italian" chip; its "Remove Italian" button calls `onChange([])`;
  - "Add" opens the list; "Pizza" and "Italian" are not offered; picking "Thai" calls
    `onChange(['italian', 'thai'])` and closes the list;
  - "Other…", type "Bao", Enter → `onChange(['italian', 'Bao'])`;
  - "Other…", type "Bao", blur to the document, then click "Add" → every `onChange` call carries
    `Bao` once (the draft saved on blur is not appended twice).
  `RestaurantDetail.test.tsx`: no "Also" group while the place has no category; on a place
  `{cuisine:'pizza', tags:['italian','bar']}`, clearing the category stores
  `cuisine: 'italian', tags: ['bar']`.
  Enrichment test: confirming a match on an uncategorized place with `tags: ['pizza']` whose
  suggestion is `pizza` writes `cuisine: 'pizza', tags: undefined`.

- [ ] **Step 2: Run to verify they fail**
  Run: `npx vitest run src/features/facets/TagEditor.test.tsx src/features/visits src/features/places`
  Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `TagEditor`: an `Eyebrow` label, one `ToggleChip` (`shape="pill"`, `tint` from
    `cuisinePillTokens`) per `tagValues(restaurant)` with an ✕ button, and an "Add" chip as the
    `useCuisinePicker` trigger. The picker is called with `value` `undefined`, options filtered to
    drop every key in `cuisineKeysOf(restaurant)`, and an `onChange` that appends to the current
    tags unless the new value's key is already among them (this is what makes blur-then-Add add
    once). Renders `CuisineOptions` with `tagEditor.groupAria` while open.
  - `PlaceInfo`: renders `TagEditor` under `CuisinePicker` only when
    `resolveCuisine(restaurant.cuisine)`; both route through `cuisinePatch(restaurant, …)` before
    `onCategoriesChange`. Keep the existing "same value, no write" guard for the category.
  - `useOsmEnrichment.confirm`: `Object.assign(patch, cuisinePatch(restaurant, { cuisine:
    suggestion }))` in place of the bare `patch.cuisine = suggestion`.
  - Add the four i18n keys to `en` and `fr`.

- [ ] **Step 4: Run** the tests above, `npm run type-check`, `npx eslint src`. Expected: PASS.

- [ ] **Step 5: Commit** — `feat(visits): edit a place's tags in its detail`

### Task 6: Tags on the list tile

**Files:**
- Modify: `src/features/RestaurantList.tsx`
- Test: `src/features/RestaurantList.test.tsx`

**Interfaces:**
- Consumes: `tagValues` (Task 1).

- [ ] **Step 1: Write the failing tests:** a place `{cuisine:'pizza', tags:['italian','bar']}`
  shows the category line text `Pizza, Italian, Bar`; a place without tags shows `Pizza` only
  (no trailing comma).

- [ ] **Step 2: Run** `npx vitest run src/features/RestaurantList.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement:** inside the existing truncating span, after the main label, a nested
  `<span className="font-normal text-gray-600">` holding `, ` + the `cuisineLabel` of each of
  `tagValues(r)` joined with `, `, rendered only when there is at least one.

- [ ] **Step 4: Run** the test file. Expected: PASS.

- [ ] **Step 5: Commit** — `feat(list): show a place's tags after its category`

### Task 7: Domain docs and full verification

**Files:**
- Modify: `CONCEPTS.md`, `docs/explanation/architecture.md` (only if it states the filter rule),
  `README.md`

- [ ] **Step 1: Update docs.** `CONCEPTS.md`: the Cuisine entry says "one main category, plus
  optional tags"; a new "Tag" entry right after it (a secondary category from the same set;
  matched by the cuisine filter; never sets color or emoji). `README.md`: one feature line.

- [ ] **Step 2: Run the full gate:** `npm test`, `npm run type-check`,
  `npx eslint . && npx prettier . --check`, `npm run check:docs`, and the demo build
  `npx vite build --mode demo --base=/tablemarks/ && sh scripts/check-demo-target.sh dist`.
  Expected: all pass (the existing `deployment.md` length warning is not ours).

- [ ] **Step 3: Commit** — `docs: describe cuisine tags`
