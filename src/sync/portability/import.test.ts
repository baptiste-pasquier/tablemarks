import { describe, it, expect } from 'vitest'
import { parseImport } from './import'
import { EXPORT_FORMAT, EXPORT_SCHEMA_VERSION } from './schema'

function envelope(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    format: EXPORT_FORMAT,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: '2026-06-13T00:00:00Z',
    records: {
      restaurants: [
        {
          id: 'r1',
          name: 'Chez Marcel',
          lat: 48,
          lng: 2,
          cuisine: 'French',
          pending: false,
          latestVerdict: 'go_back',
          latestVisitDate: '2026-05-01',
          visitCount: 1,
          updated: '2026-05-01T00:00:00Z',
          deleted: false,
        },
      ],
      visits: [
        {
          id: 'v1',
          restaurantId: 'r1',
          date: '2026-05-01',
          verdict: 'go_back',
          updated: '2026-05-01T00:00:00Z',
          deleted: false,
        },
      ],
    },
    ...over,
  })
}

describe('parseImport', () => {
  function withVisitDate(date: unknown): string {
    const base = JSON.parse(envelope()) as { records: { visits: Record<string, unknown>[] } }
    base.records.visits[0].date = date
    return JSON.stringify(base)
  }

  function withTags(tags: unknown, schemaVersion = EXPORT_SCHEMA_VERSION): string {
    const base = JSON.parse(envelope({ schemaVersion })) as {
      records: { restaurants: Record<string, unknown>[] }
    }
    base.records.restaurants[0].tags = tags
    return JSON.stringify(base)
  }

  it('imports the tags of a v3 file', () => {
    const res = parseImport(withTags(['italian']))
    expect(res).toMatchObject({ ok: true, records: { restaurants: [{ tags: ['italian'] }] } })
  })

  it('imports a v2 file without tags', () => {
    const res = parseImport(envelope({ schemaVersion: 2 }))
    expect(res).toMatchObject({ ok: true })
    expect(res.ok && res.records.restaurants[0].tags).toBeUndefined()
  })

  it('refuses tags that are not a list of strings', () => {
    expect(parseImport(withTags('italian'))).toEqual({
      ok: false,
      error: { code: 'malformed_restaurant' },
    })
    expect(parseImport(withTags([1]))).toEqual({
      ok: false,
      error: { code: 'malformed_restaurant' },
    })
  })

  it('rejects null tags in an import', () => {
    expect(parseImport(withTags(null))).toEqual({
      ok: false,
      error: { code: 'malformed_restaurant' },
    })
  })

  it('accepts empty strings without losing valid tags on sync', () => {
    expect(parseImport(withTags(['', 'italian']))).toMatchObject({
      ok: true,
      records: { restaurants: [{ tags: ['italian'] }] },
    })
  })

  it('refuses a v4 file as too new', () => {
    expect(parseImport(envelope({ schemaVersion: 4 }))).toEqual({
      ok: false,
      error: { code: 'schema_too_new', schemaVersion: 4 },
    })
  })

  it('accepts an undated visit', () => {
    const res = parseImport(withVisitDate(null))
    expect(res).toMatchObject({ ok: true, records: { visits: [{ date: null }] } })
  })

  it('still imports a v1 file', () => {
    expect(parseImport(envelope({ schemaVersion: 1 })).ok).toBe(true)
  })

  it('reads a v1 file’s empty visit date and latestVisitDate as undated', () => {
    const base = JSON.parse(withVisitDate('')) as {
      schemaVersion: number
      records: { restaurants: Record<string, unknown>[] }
    }
    base.schemaVersion = 1
    base.records.restaurants[0].latestVisitDate = ''
    expect(parseImport(JSON.stringify(base))).toMatchObject({
      ok: true,
      records: { restaurants: [{ latestVisitDate: null }], visits: [{ date: null }] },
    })
  })

  it.each(['', '2023'])('rejects an empty or partial visit date (%j)', (date) => {
    expect(parseImport(withVisitDate(date))).toMatchObject({
      ok: false,
      error: { code: 'malformed_visit' },
    })
  })

  it('parses a well-formed v1 envelope', () => {
    const res = parseImport(envelope())
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants).toHaveLength(1)
    expect(res.records.restaurants[0]).toMatchObject({ id: 'r1', cuisine: 'French' })
    expect(res.records.visits[0]).toMatchObject({ id: 'v1', verdict: 'go_back' })
  })

  it('rejects truncated / invalid JSON without throwing (AE3)', () => {
    const res = parseImport('{"format":"tablemarks-export", "schemaVersion":1,')
    expect(res.ok).toBe(false)
  })

  it('rejects a non-Tablemarks file (wrong format guard) (AE3)', () => {
    const res = parseImport(
      JSON.stringify({
        format: 'something-else',
        schemaVersion: 1,
        records: { restaurants: [], visits: [] },
      }),
    )
    expect(res.ok).toBe(false)
  })

  it('rejects a schemaVersion newer than this app understands', () => {
    const res = parseImport(envelope({ schemaVersion: EXPORT_SCHEMA_VERSION + 1 }))
    expect(res.ok).toBe(false)
  })

  it('rejects when records.restaurants is not an array', () => {
    const res = parseImport(envelope({ records: { restaurants: 'nope', visits: [] } }))
    expect(res.ok).toBe(false)
  })

  it('rejects a restaurant record missing required fields / wrong types', () => {
    const bad = JSON.stringify({
      format: EXPORT_FORMAT,
      schemaVersion: EXPORT_SCHEMA_VERSION,
      records: {
        restaurants: [
          {
            id: 'r1',
            name: 'X',
            lat: 'not-a-number',
            lng: 2,
            pending: false,
            updated: '2026-01-01T00:00:00Z',
            deleted: false,
          },
        ],
        visits: [],
      },
    })
    expect(parseImport(bad).ok).toBe(false)
  })

  it('coerces an unknown verdict on a visit rather than rejecting the file', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [],
          visits: [
            {
              id: 'v1',
              restaurantId: 'r1',
              date: '2026-05-01',
              verdict: 'bogus_verdict',
              updated: '2026-05-01T00:00:00Z',
              deleted: false,
            },
          ],
        },
      }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(['go_back', 'worth_a_detour', 'once_was_enough', 'never_again']).toContain(
      res.records.visits[0].verdict,
    )
  })

  it('rejects a record whose updated is not a parseable date (would poison LWW)', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [
            {
              id: 'r1',
              name: 'X',
              lat: 1,
              lng: 2,
              pending: false,
              latestVerdict: null,
              latestVisitDate: null,
              visitCount: 0,
              updated: 'not-a-real-timestamp',
              deleted: false,
            },
          ],
          visits: [],
        },
      }),
    )
    expect(res.ok).toBe(false)
  })

  it('rejects duplicate ids within a collection rather than silently collapsing them', () => {
    const dup = {
      id: 'r1',
      name: 'X',
      lat: 1,
      lng: 2,
      pending: false,
      latestVerdict: null,
      latestVisitDate: null,
      visitCount: 0,
      updated: '2026-05-01T00:00:00Z',
      deleted: false,
    }
    const res = parseImport(
      envelope({ records: { restaurants: [dup, { ...dup, name: 'Y' }], visits: [] } }),
    )
    expect(res.ok).toBe(false)
  })

  it('treats an absent latestVerdict as null, not a fabricated default', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [
            {
              id: 'r1',
              name: 'To try',
              lat: 1,
              lng: 2,
              pending: false,
              latestVisitDate: null,
              visitCount: 0,
              updated: '2026-05-01T00:00:00Z',
              deleted: false,
            },
          ],
          visits: [],
        },
      }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].latestVerdict).toBeNull()
  })

  it('accepts the current schema version unchanged through migration', () => {
    const res = parseImport(envelope())
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].updated).toBe('2026-05-01T00:00:00.000Z')
  })

  it('preserves a present added value on a restaurant (R3)', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [
            {
              id: 'r1',
              name: 'Chez Marcel',
              lat: 48,
              lng: 2,
              cuisine: 'French',
              pending: false,
              latestVerdict: 'go_back',
              latestVisitDate: '2026-05-01',
              visitCount: 1,
              updated: '2026-05-01T00:00:00Z',
              added: '2026-01-01T00:00:00Z',
              deleted: false,
            },
          ],
          visits: [],
        },
      }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].added).toBe('2026-01-01T00:00:00.000Z')
  })

  it('normalizes a non-canonical but valid ISO offset timestamp to the canonical UTC form (R6)', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [
            {
              id: 'r1',
              name: 'Chez Marcel',
              lat: 48,
              lng: 2,
              cuisine: 'French',
              pending: false,
              latestVerdict: 'go_back',
              latestVisitDate: '2026-05-01',
              visitCount: 1,
              updated: '2026-08-30T23:00:00+05:00',
              added: '2026-08-30T23:00:00+05:00',
              deleted: false,
            },
          ],
          visits: [],
        },
      }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].added).toBe('2026-08-30T18:00:00.000Z')
    expect(res.records.restaurants[0].updated).toBe('2026-08-30T18:00:00.000Z')
  })

  it('preserves an absent added value on a restaurant as undefined (no backfill)', () => {
    const res = parseImport(envelope())
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].added).toBeUndefined()
  })

  it('rejects a restaurant whose added is not a real ISO instant (R6)', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [
            {
              id: 'r1',
              name: 'Chez Marcel',
              lat: 48,
              lng: 2,
              cuisine: 'French',
              pending: false,
              latestVerdict: 'go_back',
              latestVisitDate: '2026-05-01',
              visitCount: 1,
              updated: '2026-05-01T00:00:00Z',
              added: 'not-a-timestamp',
              deleted: false,
            },
          ],
          visits: [],
        },
      }),
    )
    expect(res.ok).toBe(false)
  })

  it('accepts a restaurant whose added is the empty string, treating it like absent (mirrors mappers.ts sync-ingest pass-through)', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [
            {
              id: 'r1',
              name: 'Chez Marcel',
              lat: 48,
              lng: 2,
              cuisine: 'French',
              pending: false,
              latestVerdict: 'go_back',
              latestVisitDate: '2026-05-01',
              visitCount: 1,
              updated: '2026-05-01T00:00:00Z',
              added: '',
              deleted: false,
            },
          ],
          visits: [],
        },
      }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].added).toBe('')
  })

  it('rejects a visit whose date is not YYYY-MM-DD shaped (AE4)', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [],
          visits: [
            {
              id: 'v1',
              restaurantId: 'r1',
              date: 'not-a-date',
              verdict: 'go_back',
              updated: '2026-05-01T00:00:00Z',
              deleted: false,
            },
          ],
        },
      }),
    )
    expect(res.ok).toBe(false)
  })

  function withOsm(osm: unknown): string {
    const base = JSON.parse(envelope()) as { records: { restaurants: Record<string, unknown>[] } }
    base.records.restaurants[0].osm = osm
    return JSON.stringify(base)
  }

  it('keeps a well-formed OSM snapshot, known keys only', () => {
    const res = parseImport(
      withOsm({ type: 'way', id: 42, checkedAt: '2026-09-19T10:00:00Z', city: 'Lyon', extra: 1 }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].osm).toEqual({
      type: 'way',
      id: 42,
      checkedAt: '2026-09-19T10:00:00Z',
      city: 'Lyon',
    })
  })

  it('reads a null osm as absent', () => {
    const res = parseImport(withOsm(null))
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.records.restaurants[0].osm).toBeUndefined()
  })

  it('rejects a restaurant whose OSM snapshot is malformed', () => {
    expect(parseImport(withOsm({ type: 'node', id: 1.5, checkedAt: 'x' })).ok).toBe(false)
    expect(parseImport(withOsm({ type: 'node', id: 1, checkedAt: '2026-01-01', city: 3 })).ok).toBe(
      false,
    )
  })

  it('rejects a restaurant whose latestVisitDate is a full instant instead of a local day (R6)', () => {
    const res = parseImport(
      envelope({
        records: {
          restaurants: [
            {
              id: 'r1',
              name: 'X',
              lat: 1,
              lng: 2,
              pending: false,
              latestVerdict: null,
              latestVisitDate: '2026-05-01T00:00:00Z',
              visitCount: 0,
              updated: '2026-05-01T00:00:00Z',
              deleted: false,
            },
          ],
          visits: [],
        },
      }),
    )
    expect(res.ok).toBe(false)
  })
})
