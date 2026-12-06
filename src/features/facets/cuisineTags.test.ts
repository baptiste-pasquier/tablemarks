import { describe, it, expect } from 'vitest'
import { cuisineKeysOf, cuisinePatch, tagValues } from './cuisineTags'

describe('tagValues', () => {
  it('keeps resolvable tags, distinct by key, none equal to the main category', () => {
    expect(
      tagValues({ cuisine: 'italian', tags: ['Italien', 'pizza', 'Pizza', ' ', 'Bao'] }),
    ).toEqual(['pizza', 'Bao'])
  })

  it('drops a custom tag that folds to the custom main category', () => {
    expect(tagValues({ cuisine: 'Bao bar', tags: ['bao BAR', 'thai'] })).toEqual(['thai'])
  })
})

describe('cuisineKeysOf', () => {
  it('lists the main key, then the tag keys', () => {
    expect(cuisineKeysOf({ cuisine: 'pizza', tags: ['Italien'] })).toEqual(['pizza', 'italian'])
    expect(cuisineKeysOf({})).toEqual([])
  })
})

describe('cuisinePatch', () => {
  it('drops a tag that becomes the main category', () => {
    expect(cuisinePatch({ cuisine: 'pizza', tags: ['italian'] }, { cuisine: 'italian' })).toEqual({
      cuisine: 'italian',
      tags: undefined,
    })
  })

  it('promotes the first tag when the main category is cleared', () => {
    expect(
      cuisinePatch({ cuisine: 'pizza', tags: ['italian', 'bar'] }, { cuisine: undefined }),
    ).toEqual({ cuisine: 'italian', tags: ['bar'] })
    expect(cuisinePatch({ cuisine: 'pizza', tags: ['italian'] }, { cuisine: undefined })).toEqual({
      cuisine: 'italian',
      tags: undefined,
    })
  })

  it('clears tags when given an empty list', () => {
    expect(cuisinePatch({ cuisine: 'pizza', tags: ['italian'] }, { tags: [] })).toEqual({
      cuisine: 'pizza',
      tags: undefined,
    })
  })

  it('dedupes new tags', () => {
    expect(cuisinePatch({ cuisine: 'pizza' }, { tags: ['italian', 'Italien'] })).toEqual({
      cuisine: 'pizza',
      tags: ['italian'],
    })
  })
})
