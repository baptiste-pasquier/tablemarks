/// <reference path="../pb_data/types.d.ts" />

// Adds `tags` to `restaurants`: a place's secondary cuisines (see docs/reference/data-model.md).
// JSON because it is a list with no fixed values, so a new tag needs no migration. Owner-scoped
// rules on the collection already cover it.

migrate(
  (app) => {
    const restaurants = app.findCollectionByNameOrId('restaurants')
    restaurants.fields.add(new JSONField({ name: 'tags', required: false, maxSize: 2048 }))
    app.save(restaurants)
  },
  (app) => {
    const restaurants = app.findCollectionByNameOrId('restaurants')
    restaurants.fields.removeByName('tags')
    app.save(restaurants)
  },
)
