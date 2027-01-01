import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../src/env.ts'
import { handleApi } from '../src/social/api.ts'
import { acceptRequest, sendRecipe, type User } from '../src/social/db.ts'
import {
  addUser,
  ask,
  bytes,
  call,
  cookieFor,
  count,
  db,
  env,
  expectNotFound,
  freshApp,
  JPEG,
  media,
  MOV,
  MP4,
  NOW,
  PAGES,
  PNG,
  TestFixedLengthStream,
  testEnv,
  UNKNOWN_ID,
  uuid,
  UUID,
  WEBM,
  WEBP,
  WORKER,
} from './helpers.ts'

beforeAll(() => {
  // Media uploads with a Content-Length stream into R2 through the Workers FixedLengthStream.
  vi.stubGlobal('FixedLengthStream', TestFixedLengthStream)
})

beforeEach(freshApp)

afterEach(() => vi.restoreAllMocks())

const MB = 1024 * 1024
const MAX_IMAGE = 5 * MB
const MAX_VIDEO = 25 * MB

type MediaBody = { media: { key: string; type: 'image' | 'video' } }

/** A raw step upload, as the app sends it. `length` is the Content-Length header a browser sends with a file. */
function postMedia(cookie: string | undefined, data: BodyInit, type: string, length?: number | string, e: Env = env) {
  const headers: Record<string, string> = { Origin: PAGES, 'Content-Type': type, ...(cookie ? { Cookie: cookie } : {}) }
  if (length !== undefined) headers['Content-Length'] = String(length)
  const init: RequestInit & { duplex?: 'half' } = { method: 'POST', headers, body: data, duplex: 'half' }
  return handleApi(new Request(`${WORKER}/api/media`, init), e, NOW)
}

/** `head` padded with zeros to `size` bytes. */
function fileOf(head: Uint8Array, size: number): Uint8Array {
  const data = new Uint8Array(size)
  data.set(head)
  return data
}

/** A body that records, and fails, any attempt to read it. */
function unreadBody() {
  let pulled = false
  // highWaterMark 0: the stream pulls only when someone reads it.
  const body = new ReadableStream(
    {
      pull() {
        pulled = true
        throw new Error('body read')
      },
    },
    { highWaterMark: 0 },
  )
  return { body, wasRead: () => pulled }
}

/** A body that sends `chunks` one pull at a time, then fails if `fails`, else ends. */
function chunked(chunks: Uint8Array[], fails = false) {
  let at = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at < chunks.length) controller.enqueue(chunks[at++]!)
      else if (fails) controller.error(new Error('upload cut off'))
      else controller.close()
    },
  })
}

/** Uploads `data` as `type`, with its length, and returns the key the app gets back. */
async function uploaded(cookie: string, data: Uint8Array = JPEG, type = 'image/jpeg'): Promise<string> {
  const res = await postMedia(cookie, data, type, data.byteLength)
  expect(res.status).toBe(201)
  return ((await res.json()) as MediaBody).media.key
}

const mediaRows = async () =>
  (await db.prepare('SELECT key, owner_id AS ownerId, kind, content_type AS contentType, bytes, created_at AS createdAt FROM media').all()).results

const dropMedia = (cookie: string | undefined, key: string, origin: string | null = PAGES) => call('DELETE', `/api/media/${key}`, { cookie, origin })

/** Makes each of `others` an accepted friend of `me`. */
async function befriendAll(me: User, ...others: User[]) {
  for (const other of others) {
    await ask(me, other)
    await acceptRequest(db, other.id, me.id, NOW)
  }
}

const send = (cookie: string | undefined, body: unknown) => call('POST', '/api/recipes', { cookie, body })

/** A valid send to `recipientIds`, with `over` replacing top-level fields. */
const recipe = (recipientIds: string[], over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID() as string,
  title: 'Avocado toast',
  ingredients: [{ name: 'ripe avocado', qty: '1', unit: 'whole' }],
  steps: [
    { text: 'Mash the avocado.', action: 'mash' },
    { text: 'Spread it on the toast.', action: 'spread' },
  ],
  recipientIds,
  ...over,
})

const stirSteps = (n: number, text = 'Stir it.') => Array.from({ length: n }, () => ({ text, action: 'stir' }))

/** Nothing a refused send could have written. */
async function expectNothingSent() {
  expect(await count('recipes')).toBe(0)
  expect(await count('feed_items')).toBe(0)
  expect(await count('recipe_media')).toBe(0)
}

describe('POST /api/media', () => {
  it.each([
    ['a JPEG', JPEG, 'image/jpeg', 'image'],
    ['a PNG', PNG, 'image/png', 'image'],
    ['a WebP', WEBP, 'image/webp', 'image'],
    ['an MP4', MP4, 'video/mp4', 'video'],
    ['a QuickTime movie', MOV, 'video/quicktime', 'video'],
    ['a WebM', WEBM, 'video/webm', 'video'],
  ])('stores %s under media/<id>/<uuid> with its row, and answers with the uuid and kind', async (_name, head, type, kind) => {
    const me = await addUser('g-1')
    const data = fileOf(head, 1000)
    const res = await postMedia(await cookieFor(me), data, type, data.byteLength)
    expect(res.status).toBe(201)
    const body = (await res.json()) as MediaBody
    expect(body).toEqual({ media: { key: expect.stringMatching(UUID), type: kind } })
    const key = `media/${me.id}/${body.media.key}`
    expect([...media.objects.keys()]).toEqual([key])
    expect(media.objects.get(key)).toEqual({ data, contentType: type })
    expect(await mediaRows()).toEqual([{ key, ownerId: me.id, kind, contentType: type, bytes: 1000, createdAt: NOW }])
  })

  it.each([
    ['a 5 MB photo', JPEG, 'image/jpeg', MAX_IMAGE],
    ['a 25 MB video', MP4, 'video/mp4', MAX_VIDEO],
  ])('accepts %s, the cap for its kind', async (_name, head, type, size) => {
    const me = await addUser('g-1')
    const res = await postMedia(await cookieFor(me), fileOf(head, size), type, size)
    expect(res.status).toBe(201)
    expect(await mediaRows()).toMatchObject([{ bytes: size }])
    expect([...media.objects.values()][0]!.data.byteLength).toBe(size)
  })

  it.each([
    ['no Content-Length', undefined],
    ['an empty Content-Length', ''],
    ['a Content-Length that is not a number', 'abc'],
    ['a negative Content-Length', '-1'],
    ['a fractional Content-Length', '1.5'],
  ])('answers 411 length_required to an upload with %s, without reading the body', async (_name, length) => {
    const me = await addUser('g-1')
    const { body, wasRead } = unreadBody()
    const res = await postMedia(await cookieFor(me), body, 'image/jpeg', length)
    expect(res.status).toBe(411)
    expect(await res.json()).toEqual({ error: 'length_required', message: 'The upload needs a Content-Length.' })
    expect(wasRead()).toBe(false)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it.each([
    ['a photo', 'image/jpeg', MAX_IMAGE + 1],
    ['a video', 'video/mp4', MAX_VIDEO + 1],
  ])('answers 413 to %s whose Content-Length is over its cap, without reading the body', async (_name, type, size) => {
    const me = await addUser('g-1')
    const { body, wasRead } = unreadBody()
    const res = await postMedia(await cookieFor(me), body, type, size)
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    expect(wasRead()).toBe(false)
    expect(media.objects.size).toBe(0)
  })

  it.each([
    ['more than its Content-Length, in later chunks', 50, 100],
    ['more than its Content-Length, in its first chunk', 150, 100],
    ['less than its Content-Length', 50, 200],
  ])('stores nothing when the body holds %s', async (_what, chunk, length) => {
    const me = await addUser('g-1')
    const file = fileOf(JPEG, 150)
    const body = new ReadableStream({
      start(controller) {
        for (let at = 0; at < file.byteLength; at += chunk) controller.enqueue(file.slice(at, at + chunk))
        controller.close()
      },
    })
    const res = await postMedia(await cookieFor(me), body, 'image/jpeg', length)
    expect(res.status).toBe(500)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it.each([
    ['HTML sent as video/mp4', bytes('<!DOCTYPE html><script>alert(1)</script>'), 'video/mp4'],
    ['an SVG sent as image/png', bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png'],
    ['a PDF sent as image/jpeg', bytes('%PDF-1.7\n%'), 'image/jpeg'],
    ['a JPEG sent as video/mp4', JPEG, 'video/mp4'],
    ['a PNG sent as image/jpeg', PNG, 'image/jpeg'],
    ['a QuickTime movie sent as video/mp4', MOV, 'video/mp4'],
    ['a WebM sent as video/quicktime', WEBM, 'video/quicktime'],
    ['a PNG sent as image/svg+xml', PNG, 'image/svg+xml'],
    ['an MP4 sent as application/octet-stream', MP4, 'application/octet-stream'],
    ['an MP4 sent with no type', MP4, ''],
    ['an empty body', new Uint8Array(), 'image/jpeg'],
  ])('answers 415 bad_media for %s and writes nothing', async (_name, head, type) => {
    const me = await addUser('g-1')
    const data = head.byteLength ? fileOf(head, 200) : head
    const res = await postMedia(await cookieFor(me), data, type, data.byteLength)
    expect(res.status).toBe(415)
    expect(await res.json()).toMatchObject({ error: 'bad_media' })
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it('answers 500 and removes the object when the D1 write fails', async () => {
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    const failing = new Proxy(db, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop)
        return (sql: string) =>
          sql.startsWith('INSERT INTO media') ? { bind: () => ({ run: async () => Promise.reject(new Error('D1 insert failed')) }) } : target.prepare(sql)
      },
    })
    const res = await postMedia(cookie, fileOf(MP4, 1000), 'video/mp4', 1000, testEnv({ DB: failing, MEDIA: media as unknown as Env['MEDIA'] }))
    expect(res.status).toBe(500)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it('answers 500 and keeps no row when R2 put throws', async () => {
    const me = await addUser('g-1')
    media.failPut = true
    const res = await postMedia(await cookieFor(me), fileOf(MP4, 1000), 'video/mp4', 1000)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server' })
    expect(await count('media')).toBe(0)
  })

  it('answers 500 and keeps no row when R2 reads the whole body and then fails', async () => {
    const me = await addUser('g-1')
    media.put = async (_key, value) => {
      await new Response(value as ReadableStream).arrayBuffer()
      throw new Error('R2 put failed')
    }
    const res = await postMedia(await cookieFor(me), fileOf(MP4, 1000), 'video/mp4', 1000)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server' })
    expect(await count('media')).toBe(0)
  })

  it.each([
    ['holds more than its Content-Length', false],
    ['breaks off', true],
  ])('leaves no object when the put resolves and then the body %s', async (_why, fails) => {
    const me = await addUser('g-1')
    // Stores and resolves at once, and drains the stream afterwards.
    media.put = async (key, value) => {
      ;(value as ReadableStream).pipeTo(new WritableStream()).catch(() => {})
      media.objects.set(key, { data: new Uint8Array(), contentType: undefined })
      return { key }
    }
    const body = chunked([fileOf(JPEG, 80), new Uint8Array(80)], fails)
    const res = await postMedia(await cookieFor(me), body, 'image/jpeg', fails ? 200 : 100)
    expect(res.status).toBe(500)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it('answers 500 and keeps nothing when R2 reads part of the body, cancels it and fails', async () => {
    const me = await addUser('g-1')
    media.put = async (_key, value) => {
      const reader = (value as ReadableStream).getReader()
      await reader.read()
      await reader.cancel()
      throw new Error('R2 put failed')
    }
    const body = chunked([fileOf(JPEG, 80), new Uint8Array(80), new Uint8Array(80)])
    const res = await postMedia(await cookieFor(me), body, 'image/jpeg', 240)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server' })
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it.each([
    ['at once', 0],
    ['after a part of it', 2],
  ])('reads no more of the body once R2 fails %s', async (_when, reads) => {
    const me = await addUser('g-1')
    media.put = async (_key, value) => {
      const reader = (value as ReadableStream).getReader()
      for (let i = 0; i < reads; i++) await reader.read()
      reader.releaseLock()
      throw new Error('R2 put failed')
    }
    const cancel = vi.fn()
    const body = new ReadableStream({ pull: (controller) => controller.enqueue(fileOf(JPEG, 80)), cancel })
    const res = await postMedia(await cookieFor(me), body, 'image/jpeg', MAX_IMAGE)
    expect(res.status).toBe(500)
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('answers 401 when signed out and writes nothing', async () => {
    const res = await postMedia(undefined, JPEG, 'image/jpeg', JPEG.byteLength)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(media.objects.size).toBe(0)
  })
})

describe('DELETE /api/media/:key', () => {
  it('lets the owner remove an upload that no recipe uses', async () => {
    const cookie = await cookieFor(await addUser('g-1'))
    const key = await uploaded(cookie)
    const res = await dropMedia(cookie, key)
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
    await expectNotFound(await dropMedia(cookie, key))
  })

  it('answers 404 to anyone but the owner, even a friend, and keeps the upload', async () => {
    const me = await addUser('g-1')
    const friend = await addUser('g-2')
    await befriendAll(me, friend)
    const key = await uploaded(await cookieFor(me))
    await expectNotFound(await dropMedia(await cookieFor(friend), key))
    expect(media.objects.size).toBe(1)
    expect(await count('media')).toBe(1)
  })

  it('answers 404 once the upload is in a sent recipe, and keeps it', async () => {
    const me = await addUser('g-1')
    const friend = await addUser('g-2')
    await befriendAll(me, friend)
    const cookie = await cookieFor(me)
    const key = await uploaded(cookie)
    const sent = await send(cookie, recipe([friend.id], { steps: [{ text: 'Toast the bread.', action: 'toast', media: { key, type: 'image' } }] }))
    expect(sent.status).toBe(201)
    await expectNotFound(await dropMedia(cookie, key))
    expect(media.objects.size).toBe(1)
    expect(await count('media')).toBe(1)
  })

  it.each([UNKNOWN_ID, 'ABCDEF00-0000-4000-8000-000000000000', 'not-a-key'])('answers 404 for the unknown or malformed key %s', async (key) => {
    await expectNotFound(await dropMedia(await cookieFor(await addUser('g-1')), key))
  })

  it('still answers 204 when the object cannot be deleted, and logs only the key prefix', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    const key = await uploaded(cookie)
    media.failDelete = true
    const res = await dropMedia(cookie, key)
    expect(res.status).toBe(204)
    expect(await count('media')).toBe(0)
    expect(error).toHaveBeenCalledOnce()
    const logged = error.mock.calls[0]!.map(String).join(' ')
    expect(logged).toContain(`media/${me.id}`)
    expect(logged).not.toContain(key)
  })
})

describe('POST /api/recipes', () => {
  it('sends to two friends: a recipe row each, one feed item and the media links, keeping only the checked fields', async () => {
    const me = await addUser('g-me', 'Me')
    const fay = await addUser('g-fay', 'Fay')
    const gus = await addUser('g-gus', 'Gus')
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(`faces/${fay.id}/11111111-1111-1111-1111-111111111111`, fay.id).run()
    await befriendAll(me, fay, gus)
    const cookie = await cookieFor(me)
    const photo = await uploaded(cookie)
    const clip = await uploaded(cookie, MP4, 'video/mp4')

    const res = await send(cookie, {
      id: crypto.randomUUID(),
      title: '  Avocado toast  ',
      ingredients: [
        { name: ' ripe avocado ', qty: ' 1 ', unit: 'whole', id: 7 },
        { name: 'salt', qty: '', unit: '' },
      ],
      steps: [
        { text: ' Mash the avocado. ', action: 'mash', media: { key: photo, type: 'image', url: 'https://evil.example' } },
        { text: 'Spread it on the toast.', action: 'spread', media: { key: clip, type: 'video' }, note: 'extra' },
        { text: 'Serve.', action: 'serve', media: null },
      ],
      servings: 2,
      recipientIds: [gus.id, fay.id],
      nutrition: { kcal: 320 },
    })

    expect(res.status).toBe(201)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({
      sentTo: [
        { id: fay.id, name: 'Fay', faceKey: '11111111-1111-1111-1111-111111111111' },
        { id: gus.id, name: 'Gus', faceKey: null },
      ],
    })
    expect(text).not.toMatch(/faces\/|@|example\.com/)

    const payload = {
      title: 'Avocado toast',
      steps: [
        { text: 'Mash the avocado.', action: 'mash', media: { key: photo, type: 'image' } },
        { text: 'Spread it on the toast.', action: 'spread', media: { key: clip, type: 'video' } },
        { text: 'Serve.', action: 'serve' },
      ],
      ingredients: [
        { name: 'ripe avocado', qty: '1', unit: 'whole' },
        { name: 'salt', qty: '', unit: '' },
      ],
      servings: 2,
    }
    const { results: rows } = await db
      .prepare('SELECT sender_id AS senderId, recipient_id AS recipientId, title, payload, created_at AS createdAt FROM recipes ORDER BY recipient_id')
      .all<{ senderId: string; recipientId: string; title: string; payload: string; createdAt: number }>()
    const byId = [fay, gus].sort((a, b) => (a.id < b.id ? -1 : 1))
    expect(rows.map((row) => ({ ...row, payload: JSON.parse(row.payload) }))).toEqual(
      byId.map((to) => ({ senderId: me.id, recipientId: to.id, title: 'Avocado toast', payload, createdAt: NOW })),
    )
    const { results: ids } = await db.prepare('SELECT id FROM recipes').all<{ id: string }>()
    expect(ids.map(({ id }) => id)).toEqual([expect.stringMatching(UUID), expect.stringMatching(UUID)])
    expect(ids[0]!.id).not.toBe(ids[1]!.id)

    expect((await db.prepare('SELECT id, sender_id AS senderId, title, recipient_count AS recipientCount, created_at AS createdAt FROM feed_items').all()).results).toEqual([
      { id: expect.stringMatching(UUID), senderId: me.id, title: 'Avocado toast', recipientCount: 2, createdAt: NOW },
    ])

    const { results: links } = await db.prepare('SELECT recipe_id AS recipeId, media_key AS mediaKey FROM recipe_media').all()
    expect(links).toHaveLength(4)
    expect(links).toEqual(expect.arrayContaining(ids.flatMap(({ id }) => [photo, clip].map((key) => ({ recipeId: id, mediaKey: `media/${me.id}/${key}` })))))
  })

  it('sends one upload used on two steps, linked once to each recipe', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    const gus = await addUser('g-gus')
    await befriendAll(me, fay, gus)
    const cookie = await cookieFor(me)
    const media = { key: await uploaded(cookie), type: 'image' }
    const steps = [
      { text: 'Mash the avocado.', action: 'mash', media },
      { text: 'Toast the bread.', action: 'toast', media },
    ]
    expect((await send(cookie, recipe([fay.id, gus.id], { steps }))).status).toBe(201)
    const { results } = await db
      .prepare('SELECT r.recipient_id AS recipientId, m.media_key AS mediaKey FROM recipe_media m JOIN recipes r ON r.id = m.recipe_id ORDER BY r.recipient_id')
      .all()
    expect(results).toEqual([fay.id, gus.id].sort().map((recipientId) => ({ recipientId, mediaKey: `media/${me.id}/${media.key}` })))
  })

  it.each([
    ['not given', {}],
    ['null', { servings: null }],
  ])('leaves servings out of the payload when it is %s', async (_why, over) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    expect((await send(await cookieFor(me), recipe([fay.id], over))).status).toBe(201)
    const row = await db.prepare('SELECT payload FROM recipes').first<{ payload: string }>()
    expect(JSON.parse(row!.payload)).not.toHaveProperty('servings')
  })

  it('keeps servings of 1', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    expect((await send(await cookieFor(me), recipe([fay.id], { servings: 1 }))).status).toBe(201)
    const row = await db.prepare('SELECT payload FROM recipes').first<{ payload: string }>()
    expect(JSON.parse(row!.payload)).toMatchObject({ servings: 1 })
  })

  it('accepts every limit at its edge', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const res = await send(await cookieFor(me), {
      id: crypto.randomUUID(),
      title: `  ${'T'.repeat(80)}  `,
      ingredients: Array.from({ length: 40 }, () => ({ name: 'n'.repeat(80), qty: 'q'.repeat(20), unit: 'u'.repeat(20) })),
      steps: stirSteps(8, 's'.repeat(200)),
      servings: 50,
      recipientIds: [fay.id],
    })
    expect(res.status).toBe(201)
    expect(await count('recipes')).toBe(1)
  })

  it.each([
    ['a pending friend', 'pending'],
    ['a stranger', 'stranger'],
    ['the sender', 'self'],
    ['an unknown id', 'unknown'],
  ] as const)('refuses a send that includes %s with 400 bad_recipients, and writes nothing', async (_why, who) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    const other = await addUser('g-other')
    await befriendAll(me, fay)
    if (who === 'pending') await ask(me, other)
    const cookie = await cookieFor(me)
    const photo = await uploaded(cookie)
    const id = { pending: other.id, stranger: other.id, self: me.id, unknown: UNKNOWN_ID }[who]
    const res = await send(cookie, recipe([fay.id, id], { steps: [{ text: 'Toast the bread.', action: 'toast', media: { key: photo, type: 'image' } }] }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_recipients' })
    await expectNothingSent()
  })

  it.each([
    ["someone else's upload", 'theirs'],
    ['a key nobody uploaded', 'unknown'],
    ['a photo sent as a video', 'kind'],
  ] as const)('refuses a step with %s with 400 bad_media, and writes nothing', async (_why, which) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const cookie = await cookieFor(me)
    const mine = await uploaded(cookie)
    const theirs = await uploaded(await cookieFor(fay))
    const attached = { theirs: { key: theirs, type: 'image' }, unknown: { key: UNKNOWN_ID, type: 'image' }, kind: { key: mine, type: 'video' } }[which]
    const steps = [
      { text: 'Mash the avocado.', action: 'mash', media: { key: mine, type: 'image' } },
      { text: 'Toast the bread.', action: 'toast', media: attached },
    ]
    const res = await send(cookie, recipe([fay.id], { steps }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_media' })
    await expectNothingSent()
  })

  const step = { text: 'Stir it.', action: 'stir' }
  const row = { name: 'oats', qty: '1', unit: 'cup' }

  it.each([
    ['no id', { id: undefined }, /^A send needs an id\.$/],
    ['an id that is not a uuid', { id: 'send-1' }, /^A send needs an id\.$/],
    ['an uppercase id', { id: 'ABCDEF00-0000-4000-8000-000000000000' }, /^A send needs an id\.$/],
    ['an id that is not text', { id: 7 }, /^A send needs an id\.$/],
    ['a title of 81 characters', { title: 'T'.repeat(81) }, /title/],
    ['a blank title', { title: '   ' }, /title/],
    ['a title of only a zero-width space', { title: '\u200B' }, /title/],
    ['no title', { title: undefined }, /title/],
    ['a title that is not text', { title: 7 }, /title/],
    ['no steps', { steps: [] }, /steps/],
    ['9 steps', { steps: stirSteps(9) }, /steps/],
    ['steps that are not a list', { steps: 'Stir it.' }, /steps/],
    ['a step of 201 characters', { steps: [{ ...step, text: 's'.repeat(201) }] }, /step/],
    ['a blank step', { steps: [{ ...step, text: '  ' }] }, /step/],
    ['a step that is not an object', { steps: ['Stir it.'] }, /step/],
    ['the wave action', { steps: [{ ...step, action: 'wave' }] }, /action/],
    ['an action not in the list', { steps: [{ ...step, action: 'dance' }] }, /action/],
    ['media of another type', { steps: [{ ...step, media: { key: UNKNOWN_ID, type: 'audio' } }] }, /media/],
    ['media without a key', { steps: [{ ...step, media: { type: 'image' } }] }, /media/],
    ['41 ingredient rows', { ingredients: Array.from({ length: 41 }, () => row) }, /ingredient/i],
    ['ingredients that are not a list', { ingredients: 'oats' }, /ingredient/i],
    ['no ingredients', { ingredients: undefined }, /ingredient/i],
    ['an ingredient name of 81 characters', { ingredients: [{ ...row, name: 'n'.repeat(81) }] }, /ingredient/i],
    ['a blank ingredient name', { ingredients: [{ ...row, name: ' ' }] }, /ingredient/i],
    ['a quantity of 21 characters', { ingredients: [{ ...row, qty: 'q'.repeat(21) }] }, /ingredient/i],
    ['a unit of 21 characters', { ingredients: [{ ...row, unit: 'u'.repeat(21) }] }, /ingredient/i],
    ['a quantity that is not text', { ingredients: [{ ...row, qty: 1 }] }, /ingredient/i],
    ['a row that is not an object', { ingredients: ['oats'] }, /ingredient/i],
    ['0 servings', { servings: 0 }, /servings/i],
    ['51 servings', { servings: 51 }, /servings/i],
    ['1.5 servings', { servings: 1.5 }, /servings/i],
    ['servings as text', { servings: '2' }, /servings/i],
    ['no recipients', { recipientIds: [] }, /friends/],
    ['51 recipients', { recipientIds: Array.from({ length: 51 }, (_, i) => uuid(i)) }, /friends/],
    ['a repeated recipient', { recipientIds: [uuid(1), uuid(1)] }, /friends/],
    ['recipients that are not a list', { recipientIds: 'everyone' }, /friends/],
    ['a recipient id that is not text', { recipientIds: [7] }, /friends/],
  ])('answers 400 bad_recipe for %s, and writes nothing', async (_why, over, message) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const res = await send(await cookieFor(me), recipe([fay.id], over))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_recipe', message: expect.stringMatching(message) })
    await expectNothingSent()
  })

  // A control character takes 6 bytes in JSON (\u0001): the only way fields within their limits reach 32 KB.
  const C = '\u0001'
  const heavyRows = Array.from({ length: 40 }, () => ({ name: C.repeat(80), qty: C.repeat(20), unit: C.repeat(20) }))

  it('refuses a payload over 32 KB with 400 bad_recipe, though each field is within its limit', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const body = recipe([fay.id], { title: C.repeat(80), ingredients: heavyRows, steps: stirSteps(8, C.repeat(200)) })
    expect(JSON.stringify(body).length).toBeLessThan(64 * 1024)
    const res = await send(await cookieFor(me), body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_recipe', message: expect.stringMatching(/32 KB/) })
    await expectNothingSent()
  })

  it('sends a payload just under 32 KB to 50 friends, though the body is over the usual 32 KB cap', async () => {
    const me = await addUser('g-me')
    const friends: User[] = []
    for (let i = 0; i < 50; i++) friends.push(await addUser(`g-${i}`))
    await befriendAll(me, ...friends)
    const body = recipe(
      friends.map((friend) => friend.id),
      { title: 'Near the limit', ingredients: heavyRows, steps: stirSteps(2, C.repeat(200)) },
    )
    expect(JSON.stringify(body).length).toBeGreaterThan(32 * 1024)
    const res = await send(await cookieFor(me), body)
    expect(res.status).toBe(201)
    expect(((await res.json()) as { sentTo: unknown[] }).sentTo).toHaveLength(50)
    expect(await count('recipes')).toBe(50)
    expect(await db.prepare('SELECT recipient_count AS n FROM feed_items').first()).toEqual({ n: 50 })
    const { payload } = (await db.prepare('SELECT payload FROM recipes LIMIT 1').first<{ payload: string }>())!
    const size = new TextEncoder().encode(payload).byteLength
    expect(size).toBeGreaterThan(31 * 1024)
    expect(size).toBeLessThanOrEqual(32 * 1024)
  })

  it('answers 413 too_large to a body over 64 KB, and writes nothing', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const res = await send(await cookieFor(me), recipe([fay.id], { pad: 'x'.repeat(64 * 1024) }))
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    await expectNothingSent()
  })
})

describe('POST /api/recipes, sent again', () => {
  /** Me with two friends, and a send with a photo, so every table a send writes gets rows. */
  async function ready() {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay', 'Fay')
    const gus = await addUser('g-gus', 'Gus')
    await befriendAll(me, fay, gus)
    const cookie = await cookieFor(me)
    const media = { key: await uploaded(cookie), type: 'image' }
    const body = recipe([fay.id, gus.id], { steps: [{ text: 'Toast the bread.', action: 'toast', media }] })
    return { me, fay, gus, cookie, body }
  }

  async function expectOneSend(id: string, responses: Response[]) {
    expect(responses.map((res) => res.status)).toEqual([201, 201])
    const [first, second] = (await Promise.all(responses.map((res) => res.json()))) as { sentTo: { name: string }[] }[]
    expect(first!.sentTo.map(({ name }) => name).sort()).toEqual(['Fay', 'Gus'])
    expect(second).toEqual(first)
    expect((await db.prepare('SELECT id FROM feed_items').all()).results).toEqual([{ id }])
    expect(await count('recipes')).toBe(2)
    expect(await db.prepare('SELECT COUNT(DISTINCT recipient_id) AS n FROM recipes').first()).toEqual({ n: 2 })
    expect(await count('recipe_media')).toBe(2)
  }

  it('counts the same id once', async () => {
    const { cookie, body } = await ready()
    await expectOneSend(body.id, [await send(cookie, body), await send(cookie, body)])
  })

  /** A database where neither of the first two id lookups returns until both have read, so both requests find no send. */
  function bothLookFirst() {
    let lookups = 0
    let release = () => {}
    const bothRead = new Promise<void>((resolve) => (release = resolve))
    return new Proxy(db, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop)
        return (sql: string) => {
          const statement = target.prepare(sql)
          if (!sql.includes('FROM feed_items WHERE id')) return statement
          return {
            bind: (id: string) => ({
              first: async () => {
                const row = await statement.bind(id).first()
                if (++lookups === 2) release()
                if (lookups <= 2) await bothRead
                return row
              },
            }),
          }
        }
      },
    })
  }

  it('counts the same id once when both arrive together', async () => {
    const { cookie, body } = await ready()
    const racing = testEnv({ DB: bothLookFirst(), MEDIA: media as unknown as Env['MEDIA'] })
    const post = () => call('POST', '/api/recipes', { cookie, body }, racing)
    await expectOneSend(body.id, await Promise.all([post(), post()]))
  })

  // The lookup of the id comes before every check that can fail by then.
  it.each<[string, (sent: Awaited<ReturnType<typeof ready>>) => Promise<unknown>, string[]]>([
    ['someone who got it is no longer a friend', ({ cookie, fay }) => call('DELETE', `/api/friends/${fay.id}`, { cookie }), ['Gus']],
    ['its photo is gone', () => db.prepare('DELETE FROM media').run(), ['Fay', 'Gus']],
  ])('is still answered as sent when %s, and writes nothing', async (_why, meanwhile, names) => {
    const sent = await ready()
    expect((await send(sent.cookie, sent.body)).status).toBe(201)
    await meanwhile(sent)
    const written = async () => [await count('feed_items'), await count('recipes'), await count('recipe_media')]
    const before = await written()
    const res = await send(sent.cookie, sent.body)
    expect(res.status).toBe(201)
    expect(((await res.json()) as { sentTo: { name: string }[] }).sentTo.map(({ name }) => name).sort()).toEqual(names)
    expect(await written()).toEqual(before)
  })

  it('refuses an id that another sender used, and writes nothing of theirs', async () => {
    const { me, fay, gus, cookie, body } = await ready()
    expect((await send(cookie, body)).status).toBe(201)
    const res = await send(await cookieFor(fay), recipe([me.id], { id: body.id }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_recipe', message: 'That recipe could not be sent. Try again.' })
    expect(await count('feed_items')).toBe(1)
    expect(await count('recipes')).toBe(2)
    expect(await count('recipe_media')).toBe(2)
    expect((await db.prepare('SELECT DISTINCT recipient_id AS id FROM recipes ORDER BY id').all()).results).toEqual([fay.id, gus.id].sort().map((id) => ({ id })))
  })

  it('takes the same recipe with a new id as a second send', async () => {
    const { cookie, body } = await ready()
    expect((await send(cookie, body)).status).toBe(201)
    expect((await send(cookie, { ...body, id: crypto.randomUUID() })).status).toBe(201)
    expect(await count('feed_items')).toBe(2)
    expect(await count('recipes')).toBe(4)
    expect(await count('recipe_media')).toBe(4)
  })

  it('answers 500 and writes nothing when the batch fails for another reason', async () => {
    const { cookie, body } = await ready()
    const failing = new Proxy(db, {
      get: (target, prop) => (prop === 'batch' ? async () => Promise.reject(new Error('D1 batch failed')) : Reflect.get(target, prop)),
    })
    const res = await call('POST', '/api/recipes', { cookie, body }, testEnv({ DB: failing, MEDIA: media as unknown as Env['MEDIA'] }))
    expect(res.status).toBe(500)
    await expectNothingSent()
  })
})

const DAY = 24 * 60 * 60 * 1000
const UPLOAD_CAP = 200 * MB

describe('daily upload limit', () => {
  const LIMIT = { error: 'upload_limit', message: "You've uploaded 200 MB today. Try again tomorrow." }

  /** A media row for an upload already made, so a test need not send 200 MB. */
  const earlier = (ownerId: string, size: number, createdAt = NOW) =>
    db
      .prepare("INSERT INTO media (key, owner_id, kind, content_type, bytes, created_at) VALUES (?, ?, 'video', 'video/mp4', ?, ?)")
      .bind(`media/${ownerId}/${crypto.randomUUID()}`, ownerId, size, createdAt)
      .run()

  const upload = (cookie: string) => postMedia(cookie, fileOf(JPEG, 1000), 'image/jpeg', 1000)

  it('takes an upload that brings the last 24 hours to exactly 200 MB', async () => {
    const me = await addUser('g-1')
    await earlier(me.id, UPLOAD_CAP - 1000)
    expect((await upload(await cookieFor(me))).status).toBe(201)
  })

  it('answers 429 upload_limit to an upload that would pass 200 MB in 24 hours, before reading the body', async () => {
    const me = await addUser('g-1')
    await earlier(me.id, UPLOAD_CAP - 1999)
    await earlier(me.id, 1000, NOW - DAY + 1)
    const { body, wasRead } = unreadBody()
    const res = await postMedia(await cookieFor(me), body, 'image/jpeg', 1000)
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual(LIMIT)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(wasRead()).toBe(false)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(2)
  })

  it('does not count uploads 24 hours old or older, or anyone else\'s', async () => {
    const me = await addUser('g-1')
    const other = await addUser('g-2')
    await earlier(me.id, UPLOAD_CAP, NOW - DAY)
    await earlier(other.id, UPLOAD_CAP)
    expect((await upload(await cookieFor(me))).status).toBe(201)
  })
})

describe('daily send limit', () => {
  const LIMIT = { error: 'send_limit', message: "You've sent 100 recipes today. Try again tomorrow." }

  /** A feed item for a send already made to `recipients` friends. */
  const earlier = (senderId: string, recipients: number, createdAt = NOW) =>
    db
      .prepare('INSERT INTO feed_items (id, sender_id, title, recipient_count, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), senderId, 'Toast', recipients, createdAt)
      .run()

  const recipientsCounted = async (senderId: string) =>
    (await db.prepare('SELECT SUM(recipient_count) AS n FROM feed_items WHERE sender_id = ?').bind(senderId).first<{ n: number }>())!.n

  async function ready() {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay', 'Fay')
    const gus = await addUser('g-gus', 'Gus')
    await befriendAll(me, fay, gus)
    return { me, fay, gus, cookie: await cookieFor(me) }
  }

  async function expectRefused(res: Response) {
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual(LIMIT)
  }

  it('takes a send that brings the last 24 hours to exactly 100 recipients', async () => {
    const { me, fay, gus, cookie } = await ready()
    await earlier(me.id, 98)
    expect((await send(cookie, recipe([fay.id, gus.id]))).status).toBe(201)
    expect(await recipientsCounted(me.id)).toBe(100)
  })

  it('answers 429 send_limit to a send that would pass 100 recipients, and writes nothing', async () => {
    const { me, fay, gus, cookie } = await ready()
    await earlier(me.id, 50)
    await earlier(me.id, 49, NOW - DAY + 1)
    await expectRefused(await send(cookie, recipe([fay.id, gus.id])))
    expect(await count('feed_items')).toBe(2)
    expect(await count('recipes')).toBe(0)
    expect(await count('recipe_media')).toBe(0)
  })

  it('does not count sends 24 hours old or older, or anyone else\'s', async () => {
    const { me, fay, cookie } = await ready()
    await earlier(me.id, 100, NOW - DAY)
    await earlier(fay.id, 100)
    expect((await send(cookie, recipe([fay.id]))).status).toBe(201)
  })

  it('answers a retried send (same id) as sent, even at the limit, and counts it once', async () => {
    const { me, fay, gus, cookie } = await ready()
    await earlier(me.id, 98)
    const body = recipe([fay.id, gus.id])
    expect((await send(cookie, body)).status).toBe(201)
    expect((await send(cookie, body)).status).toBe(201)
    expect(await recipientsCounted(me.id)).toBe(100)
  })

  it('still counts recipients who already opened', async () => {
    const { me, fay, gus, cookie } = await ready()
    await earlier(me.id, 98)
    expect((await send(cookie, recipe([fay.id, gus.id]))).status).toBe(201)
    for (const friend of [fay, gus]) {
      const { id } = (await db.prepare('SELECT id FROM recipes WHERE recipient_id = ?').bind(friend.id).first<{ id: string }>())!
      expect((await call('POST', `/api/recipes/${id}/open`, { cookie: await cookieFor(friend) })).status).toBe(200)
    }
    expect(await count('recipes')).toBe(0)
    await expectRefused(await send(cookie, recipe([fay.id])))
  })

  /** A database where `meanwhile` runs after a send has looked up its id and before it counts the day's recipients. */
  const beforeCount = (meanwhile: () => Promise<unknown>) =>
    new Proxy(db, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop)
        return (sql: string) => {
          const statement = target.prepare(sql)
          if (!sql.includes('SUM(recipient_count)')) return statement
          return {
            bind: (...values: unknown[]) => ({
              first: async () => {
                await meanwhile()
                return statement.bind(...values).first()
              },
            }),
          }
        }
      },
    })

  const sendTo = (database: D1Database, cookie: string, body: unknown) =>
    call('POST', '/api/recipes', { cookie, body }, testEnv({ DB: database, MEDIA: media as unknown as Env['MEDIA'] }))

  it('answers a retry as sent when its own send fills the limit while it is being checked', async () => {
    const { me, fay, gus, cookie } = await ready()
    await earlier(me.id, 98)
    const body = recipe([fay.id, gus.id])
    let raced = false
    const original = () => {
      raced = true
      return sendRecipe(db, { id: body.id, senderId: me.id, title: body.title, payload: '{}', recipientIds: body.recipientIds, mediaKeys: [] }, NOW)
    }
    const res = await sendTo(beforeCount(original), cookie, body)
    expect(raced).toBe(true)
    expect(res.status).toBe(201)
    expect(((await res.json()) as { sentTo: { name: string }[] }).sentTo.map(({ name }) => name).sort()).toEqual(['Fay', 'Gus'])
    expect((await db.prepare('SELECT id FROM feed_items WHERE id = ?').bind(body.id).all()).results).toHaveLength(1)
    expect(await count('recipes')).toBe(2)
  })

  it('still answers 429 send_limit when a different send fills the limit while it is being checked', async () => {
    const { me, fay, cookie } = await ready()
    await earlier(me.id, 99)
    let raced = false
    const other = () => {
      raced = true
      return earlier(me.id, 1)
    }
    await expectRefused(await sendTo(beforeCount(other), cookie, recipe([fay.id])))
    expect(raced).toBe(true)
    expect(await count('feed_items')).toBe(2)
    expect(await count('recipes')).toBe(0)
  })

  it('names what is wrong with a send before the limit', async () => {
    const { me, fay, cookie } = await ready()
    await earlier(me.id, 100)
    const steps = [{ text: 'Toast the bread.', action: 'toast', media: { key: UNKNOWN_ID, type: 'image' } }]
    const res = await send(cookie, recipe([fay.id], { steps }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_media' })
  })
})

describe('media and send logs', () => {
  it('never writes a title, step text, ingredient name or media key', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    const pending = await addUser('g-pending')
    await befriendAll(me, fay)
    await ask(me, pending)
    const cookie = await cookieFor(me)
    const key = await uploaded(cookie)
    const spare = await uploaded(cookie, MP4, 'video/mp4')
    const body = recipe([fay.id], {
      title: 'Secret family porridge',
      ingredients: [{ name: 'grandma oats', qty: '1', unit: 'cup' }],
      steps: [{ text: 'Whisper to the oats.', action: 'stir', media: { key, type: 'image' } }],
    })
    expect((await send(cookie, { ...body, recipientIds: [fay.id, pending.id] })).status).toBe(400)
    expect((await send(cookie, body)).status).toBe(201)
    expect((await dropMedia(cookie, spare)).status).toBe(204)
    expect((await dropMedia(cookie, key)).status).toBe(404)
    const lines = [...log.mock.calls, ...error.mock.calls].map((args) => args.map(String).join(' '))
    for (const line of lines) {
      for (const secret of ['Secret family porridge', 'grandma oats', 'Whisper to the oats.', key, spare]) expect(line).not.toContain(secret)
    }
    expect(log.mock.calls.map(([line]) => (JSON.parse(line as string) as { path: string }).path)).toEqual([
      '/api/media',
      '/api/media',
      '/api/recipes',
      '/api/recipes',
      '/api/media/<redacted>',
      '/api/media/<redacted>',
    ])
  })

  it('writes /api/media/<redacted> for any path that holds a key, whatever the answer', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const cookie = await cookieFor(await addUser('g-me'))
    const key = await uploaded(cookie)
    log.mockClear()
    await dropMedia(cookie, key)
    await dropMedia(cookie, key)
    await dropMedia(undefined, key)
    await dropMedia(cookie, key, 'https://evil.example')
    await call('GET', `/api/media/${key}`, { cookie })
    await call('DELETE', `/api/media/${key}/`, { cookie })
    const lines = log.mock.calls.map(([line]) => line as string)
    expect(lines.map((line) => (JSON.parse(line) as { status: number }).status)).toEqual([204, 404, 401, 403, 404, 404])
    for (const line of lines) {
      expect(line).not.toContain(key)
      expect(JSON.parse(line)).toMatchObject({ path: '/api/media/<redacted>' })
    }
  })
})
