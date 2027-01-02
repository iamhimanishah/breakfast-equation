import { beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index.ts'
import { cleanUp } from '../src/social/cleanup.ts'
import { addMedia, type User } from '../src/social/db.ts'
import { mediaObjectKey } from '../src/social/media.ts'
import { addUser, count, db, env, freshApp, media, NOW, uuid } from './helpers.ts'

beforeEach(freshApp)

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const NOTHING = { recipes: 0, media: 0, grants: 0, sessions: 0, aiUses: 0, orphans: 0, failed: [] }

const people = async () => ({ sam: await addUser('g-sam', 'Sam'), me: await addUser('g-me', 'Me') })

async function recipe(id: string, from: User, to: User, createdAt: number) {
  await db
    .prepare('INSERT INTO recipes (id, sender_id, recipient_id, title, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, from.id, to.id, 'Secret title', '{}', createdAt)
    .run()
}

/** An upload of `owner`'s, row and object, and its key. */
async function file(owner: User, n: number, createdAt: number, openedAt?: number) {
  const key = mediaObjectKey(owner.id, uuid(n))
  await addMedia(db, { key, ownerId: owner.id, kind: 'image', contentType: 'image/jpeg', bytes: 1 }, createdAt)
  if (openedAt !== undefined) await db.prepare('UPDATE media SET last_opened_at = ? WHERE key = ?').bind(openedAt, key).run()
  await media.put(key, new Uint8Array([1]))
  return key
}

const link = (recipeId: string, key: string) => db.prepare('INSERT INTO recipe_media (recipe_id, media_key) VALUES (?, ?)').bind(recipeId, key).run()

const session = (hash: string, user: User, expiresAt: number) =>
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(hash, user.id, expiresAt).run()

const grant = (hash: string, key: string, viewer: User, expiresAt: number) =>
  db.prepare('INSERT INTO media_grants (token_hash, media_key, viewer_id, expires_at) VALUES (?, ?, ?, ?)').bind(hash, key, viewer.id, expiresAt).run()

const aiUse = (user: User, day: string) => db.prepare('INSERT INTO ai_uses (user_id, day, count) VALUES (?, ?, 1)').bind(user.id, day).run()

/** One column of every row, sorted. */
const column = async (table: string, name: string) =>
  (await db.prepare(`SELECT ${name} AS v FROM ${table} ORDER BY ${name}`).all<{ v: string | number }>()).results.map((r) => r.v)

const stored = () => [...media.objects.keys()].sort()

describe('cleanUp', () => {
  it('removes unopened recipes older than 30 days, with their media links', async () => {
    const { sam, me } = await people()
    await recipe('old', sam, me, NOW - 30 * DAY - 1)
    await recipe('edge', sam, me, NOW - 30 * DAY)
    await link('old', await file(sam, 1, NOW))
    await link('edge', await file(sam, 2, NOW))

    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, recipes: 1 })
    expect(await column('recipes', 'id')).toEqual(['edge'])
    expect(await column('recipe_media', 'recipe_id')).toEqual(['edge'])
  })

  it('removes a file with no recipe a day after its last opening, or its upload if never opened, with its object', async () => {
    const { sam } = await people()
    await file(sam, 1, NOW - DAY - 1)
    const freshUpload = await file(sam, 2, NOW - DAY)
    await file(sam, 3, NOW - 40 * DAY, NOW - DAY - 1)
    const openedADayAgo = await file(sam, 4, NOW - 40 * DAY, NOW - DAY)
    // Opened a moment ago: its recipe row is gone, but its viewer is still watching.
    const watching = await file(sam, 5, NOW - 40 * DAY, NOW - 20 * MINUTE)

    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, media: 2 })
    expect(await column('media', 'key')).toEqual([freshUpload, openedADayAgo, watching])
    expect(stored()).toEqual([freshUpload, openedADayAgo, watching])
  })

  it('keeps a file that an unopened recipe still uses, however old', async () => {
    const { sam, me } = await people()
    await recipe('waiting', sam, me, NOW - 29 * DAY)
    const key = await file(sam, 1, NOW - 90 * DAY, NOW - 60 * DAY)
    await link('waiting', key)

    expect(await cleanUp(env, NOW)).toEqual(NOTHING)
    expect(stored()).toEqual([key])
  })

  it("removes an expired recipe's files in the same run, but not one another recipe shares", async () => {
    const { sam, me } = await people()
    const other = await addUser('g-other')
    await recipe('old', sam, me, NOW - 31 * DAY)
    await recipe('new', sam, other, NOW - DAY)
    const own = await file(sam, 1, NOW - 31 * DAY)
    const shared = await file(sam, 2, NOW - 31 * DAY)
    await link('old', own)
    await link('old', shared)
    await link('new', shared)

    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, recipes: 1, media: 1 })
    expect(stored()).toEqual([shared])
  })

  it('removes expired grants and sessions', async () => {
    const { sam, me } = await people()
    const key = await file(sam, 1, NOW)
    await grant('spent', key, me, NOW)
    await grant('live', key, me, NOW + 1)
    await session('spent', me, NOW)
    await session('live', me, NOW + 1)

    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, grants: 1, sessions: 1 })
    expect(await column('media_grants', 'token_hash')).toEqual(['live'])
    expect(await column('sessions', 'token_hash')).toEqual(['live'])
  })

  it("removes AI-use rows from before today's UTC day", async () => {
    const { me } = await people()
    await aiUse(me, '2027-01-14')
    await aiUse(me, '2027-01-15')

    expect(await cleanUp(env, Date.UTC(2027, 0, 15))).toEqual({ ...NOTHING, aiUses: 1 })
    expect(await column('ai_uses', 'day')).toEqual(['2027-01-15'])
    expect(await cleanUp(env, Date.UTC(2027, 0, 15, 23, 59, 59, 999))).toEqual(NOTHING)
  })

  it('removes an object with no row once it is over a day old, and never lists faces', async () => {
    const { sam } = await people()
    const orphan = `media/${sam.id}/${uuid(1)}`
    const face = `faces/${sam.id}/${uuid(2)}`
    await media.put(orphan, new Uint8Array([1]))
    await media.put(face, new Uint8Array([1]))
    // R2 stamps `uploaded` from the real clock, so these ages are measured from it.
    const uploaded = media.uploaded.get(orphan)!.getTime()
    const kept = await file(sam, 3, uploaded + DAY)
    const list = vi.spyOn(media, 'list')

    expect(await cleanUp(env, uploaded + DAY)).toEqual(NOTHING)
    expect(stored()).toEqual([face, orphan, kept])
    expect(await cleanUp(env, uploaded + DAY + 1)).toEqual({ ...NOTHING, orphans: 1 })
    expect(stored()).toEqual([face, kept])
    expect(list.mock.calls.map(([options]) => options?.prefix)).toEqual(['media/', 'media/'])
  })

  it('finds orphans on every page of the listing', async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    // 250 objects, in key order: every tenth has a row.
    const kept: string[] = []
    for (let n = 0; n < 250; n++) {
      if (n % 10 === 0) kept.push(await file(sam, n, later))
      else await media.put(mediaObjectKey(sam.id, uuid(n)), new Uint8Array([1]))
    }
    const list = vi.spyOn(media, 'list')

    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, orphans: 225 })
    expect(stored()).toEqual(kept)
    expect(list.mock.calls.map(([options]) => options?.limit)).toEqual([100, 100, 100])
  })

  it('keeps listing while R2 says the listing is truncated, even after a short page', async () => {
    const { sam } = await people()
    for (let n = 0; n < 3; n++) await media.put(mediaObjectKey(sam.id, uuid(n)), new Uint8Array([1]))
    const list = media.list
    vi.spyOn(media, 'list').mockImplementation((options) => list({ ...options, limit: 1 }))

    expect(await cleanUp(env, Date.now() + 2 * DAY)).toEqual({ ...NOTHING, orphans: 3 })
    expect(stored()).toEqual([])
  })

  /** Makes each listing page hold one key, so a run's 50 passes reach 50 keys. */
  function oneKeyPages() {
    const list = media.list
    return vi.spyOn(media, 'list').mockImplementation((options) => list({ ...options, limit: 1 }))
  }

  /** `n` files with rows, first in key order, and the key that comes after them all. */
  async function filesThenKey(owner: User, n: number, createdAt: number) {
    for (let i = 0; i < n; i++) await file(owner, i, createdAt)
    return mediaObjectKey(owner.id, uuid(n))
  }

  it('goes on the next run from where the last one stopped', async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    const orphan = await filesThenKey(sam, 50, later)
    await media.put(orphan, new Uint8Array([1]))
    const list = oneKeyPages()

    expect(await cleanUp(env, later)).toEqual(NOTHING)
    const saved = mediaObjectKey(sam.id, uuid(49))
    expect(await column('cleanup_state', 'value')).toEqual([saved])
    list.mockClear()

    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, orphans: 1 })
    expect(stored()).not.toContain(orphan)
    expect(list.mock.calls[0]![0]).toMatchObject({ prefix: 'media/', startAfter: saved })
  })

  it('forgets its place at the end of the listing, so the next run starts from the first key', async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    await filesThenKey(sam, 60, later)
    const list = oneKeyPages()

    await cleanUp(env, later)
    expect(await count('cleanup_state')).toBe(1)
    await cleanUp(env, later)
    expect(await count('cleanup_state')).toBe(0)
    list.mockClear()

    await cleanUp(env, later)
    expect(list.mock.calls[0]![0]?.startAfter).toBeUndefined()
    expect(list.mock.calls).toHaveLength(50)
  })

  it('finds an orphan behind its place once the listing wraps around', async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    await filesThenKey(sam, 60, later)
    oneKeyPages()
    expect(await cleanUp(env, later)).toEqual(NOTHING)

    // Sorts before every key the first run listed.
    const orphan = `media/${sam.id}/!`
    await media.put(orphan, new Uint8Array([1]))

    expect(await cleanUp(env, later)).toEqual(NOTHING)
    expect(stored()).toContain(orphan)
    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, orphans: 1 })
    expect(stored()).not.toContain(orphan)
  })

  it('names the orphan step as failed when its place cannot be saved, and logs no key', async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    await filesThenKey(sam, 60, later)
    await db.prepare("CREATE TRIGGER no_place BEFORE INSERT ON cleanup_state BEGIN SELECT RAISE(ABORT, 'secret-key'); END").run()
    oneKeyPages()
    const log = vi.spyOn(console, 'log')
    const error = vi.spyOn(console, 'error')
    log.mockClear()

    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, failed: ['orphans'] })
    const logged = JSON.stringify([log.mock.calls, error.mock.calls])
    expect(logged).not.toContain('secret-key')
    expect(logged).not.toContain('media/')
  })

  it('keeps the place of the last page it finished when a deletion throws, and carries on from there', async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    const bad = await filesThenKey(sam, 10, later)
    await media.put(bad, new Uint8Array([1]))
    const list = oneKeyPages()
    const remove = media.delete
    const failing = vi.spyOn(media, 'delete').mockImplementation(async (keys) => {
      if ([keys].flat().includes(bad)) throw new Error('R2 delete failed')
      return remove(keys)
    })

    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, failed: ['orphans'] })
    const saved = mediaObjectKey(sam.id, uuid(9))
    expect(await column('cleanup_state', 'value')).toEqual([saved])

    failing.mockRestore()
    list.mockClear()
    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, orphans: 1 })
    expect(list.mock.calls[0]![0]).toMatchObject({ startAfter: saved })
    expect(stored()).not.toContain(bad)
  })

  it("saves a page's last key as its place, so the next run starts after the whole page", async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    // Two pages of 3 rows, then an orphan whose deletion throws, which stops the run on the third page.
    const bad = await filesThenKey(sam, 6, later)
    await media.put(bad, new Uint8Array([1]))
    const list = media.list
    const listed = vi.spyOn(media, 'list').mockImplementation((options) => list({ ...options, limit: 3 }))
    const failing = vi.spyOn(media, 'delete').mockRejectedValue(new Error('R2 delete failed'))

    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, failed: ['orphans'] })
    const saved = mediaObjectKey(sam.id, uuid(5))
    expect(await column('cleanup_state', 'value')).toEqual([saved])

    failing.mockRestore()
    listed.mockClear()
    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, orphans: 1 })
    expect(listed.mock.calls[0]![0]).toMatchObject({ startAfter: saved })
    expect(stored()).not.toContain(bad)
  })

  it('gets past the pages it handled when a run is cut off before it ends', async () => {
    const { sam } = await people()
    const later = Date.now() + 2 * DAY
    const orphan = await filesThenKey(sam, 40, later)
    await media.put(orphan, new Uint8Array([1]))
    // Every run gets 30 pages, then never hears back: nothing after that point runs, as at a CPU limit.
    const list = media.list
    let pages = 0
    let cutOff = () => {}
    vi.spyOn(media, 'list').mockImplementation((options) => {
      if (++pages <= 30) return list({ ...options, limit: 1 })
      cutOff()
      return new Promise<never>(() => {})
    })
    /** Runs the cleanup until it ends or is cut off. */
    const night = () => {
      pages = 0
      const stopped = new Promise<void>((resolve) => (cutOff = resolve))
      return Promise.race([cleanUp(env, later), stopped])
    }

    await night()
    expect(stored()).toContain(orphan)
    await night()
    expect(stored()).not.toContain(orphan)
  })

  it('works in passes of 100, at most 50 a step', async () => {
    const { me } = await people()
    await db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5001)
         INSERT INTO sessions (token_hash, user_id, expires_at) SELECT 'h' || i, ?, ? FROM n`,
      )
      .bind(me.id, NOW)
      .run()

    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, sessions: 5000 })
    expect(await count('sessions')).toBe(1)
    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, sessions: 1 })
  })

  it('removes more than one pass of recipes, files, grants and AI-use rows in one run', async () => {
    const { sam, me } = await people()
    const live = await file(sam, 999, NOW)
    for (let n = 0; n < 101; n++) {
      await recipe(`r${n}`, sam, me, NOW - 31 * DAY)
      await file(sam, n, NOW - 2 * DAY)
      await grant(`g${n}`, live, me, NOW)
      await aiUse(me, `2026-${n}`)
    }

    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, recipes: 101, media: 101, grants: 101, aiUses: 101 })
    expect(stored()).toEqual([live])
  })

  it('goes on after a step fails, names the step, and logs no error message', async () => {
    const { me } = await people()
    await session('spent', me, NOW)
    await aiUse(me, '2020-01-01')
    await db.prepare("CREATE TRIGGER no_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'secret-key'); END").run()
    const log = vi.spyOn(console, 'log')
    const error = vi.spyOn(console, 'error')
    log.mockClear()

    expect(await cleanUp(env, NOW)).toEqual({ ...NOTHING, aiUses: 1, failed: ['sessions'] })
    expect(log.mock.calls).toHaveLength(1)
    expect(JSON.parse(log.mock.calls[0]![0] as string)).toMatchObject({ aiUses: 1, sessions: 0, failed: ['sessions'] })
    expect(JSON.stringify([log.mock.calls, error.mock.calls])).not.toContain('secret-key')
  })

  it('counts the rows it removed when R2 delete fails, and a later run removes the objects', async () => {
    const { sam, me } = await people()
    await file(sam, 1, Date.now() - 2 * DAY)
    const later = Date.now() + 2 * DAY
    await session('spent', me, later)
    media.failDelete = true

    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, media: 1, sessions: 1, failed: ['media', 'orphans'] })
    expect(await count('media')).toBe(0)
    expect(stored()).toHaveLength(1)

    media.failDelete = false
    expect(await cleanUp(env, later)).toEqual({ ...NOTHING, orphans: 1 })
    expect(stored()).toEqual([])
  })

  it('logs one line of counts, with no keys, ids, names or titles', async () => {
    const { sam, me } = await people()
    await recipe('old', sam, me, NOW - 31 * DAY)
    await file(sam, 1, NOW - 2 * DAY)
    const log = vi.spyOn(console, 'log')
    log.mockClear()

    await cleanUp(env, NOW)
    expect(log.mock.calls).toHaveLength(1)
    const line = JSON.parse(log.mock.calls[0]![0] as string) as { ms: number }
    expect(line).toEqual({ cron: 'cleanup', recipes: 1, media: 1, grants: 0, sessions: 0, aiUses: 0, orphans: 0, ms: expect.any(Number) })
  })
})

describe('scheduled', () => {
  it('runs the cleanup and lets the runtime wait for it', async () => {
    const { me } = await people()
    await session('spent', me, Date.now() - 1)
    const waiting: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waiting.push(p) } as unknown as ExecutionContext

    worker.scheduled({} as ScheduledController, env, ctx)
    expect(waiting).toHaveLength(1)
    await waiting[0]
    expect(await count('sessions')).toBe(0)
  })
})
