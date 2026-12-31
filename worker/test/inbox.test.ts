import { beforeEach, describe, expect, it } from 'vitest'
import { acceptRequest, addMedia, removeFriendship, sendRecipe, type User } from '../src/social/db.ts'
import { mediaObjectKey } from '../src/social/media.ts'
import { addUser, ask, call, cookieFor, count, db, freshApp, NOW, UNKNOWN_ID, uuid } from './helpers.ts'

beforeEach(freshApp)

const MINUTE = 60_000

type From = { id: string; name: string; faceKey: string | null }
type Cards = { cards: { id: string; title: string; from: From; sentAt: number }[] }
type Opened = {
  recipe: {
    title: string
    from: From
    steps: { text: string; action: string; media?: { url: string; type: string } }[]
    ingredients: unknown[]
    servings?: number
  }
}

async function befriend(a: User, b: User) {
  await ask(a, b)
  await acceptRequest(db, b.id, a.id, NOW)
}

const ingredients = [{ name: 'ripe avocado', qty: '1', unit: 'whole' }]
const plain = [{ text: 'Mash the avocado.', action: 'mash' }]

/** An upload of `from`'s, as POST /api/media records it. */
const upload = (from: User, n: number, kind: 'image' | 'video') =>
  addMedia(db, { key: mediaObjectKey(from.id, uuid(n)), ownerId: from.id, kind, contentType: kind === 'image' ? 'image/jpeg' : 'video/mp4', bytes: 1 }, NOW - MINUTE)

/** Sends one recipe the way the send route stores it, and returns the id of the first recipient's copy. */
async function deliver(from: User, to: User[], { title = 'Avocado toast', steps = plain as object[], mediaKeys = [] as string[], servings = undefined as number | undefined, at = NOW } = {}) {
  const payload = JSON.stringify({ title, steps, ingredients, ...(servings === undefined ? {} : { servings }) })
  const before = (await db.prepare('SELECT id FROM recipes').all<{ id: string }>()).results.map((r) => r.id)
  await sendRecipe(db, { id: crypto.randomUUID(), senderId: from.id, title, payload, recipientIds: to.map((u) => u.id), mediaKeys }, at)
  const { results } = await db.prepare('SELECT id FROM recipes WHERE recipient_id = ?').bind(to[0]!.id).all<{ id: string }>()
  return results.find((r) => !before.includes(r.id))!.id
}

const inbox = async (cookie: string) => {
  const res = await call('GET', '/api/inbox', { cookie })
  expect(res.status).toBe(200)
  return ((await res.json()) as Cards).cards
}

const open = (cookie: string | undefined, id: string, origin?: string | null) => call('POST', `/api/recipes/${id}/open`, { cookie, origin })

async function expectGone(res: Response) {
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({ error: 'gone', message: "This recipe was already watched or isn't yours." })
}

const sha256 = async (text: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('')

/** Two friends and the second's cookie. */
async function pair() {
  const sam = await addUser('g-sam', 'Sam')
  const me = await addUser('g-me', 'Me')
  await befriend(sam, me)
  return { sam, me, cookie: await cookieFor(me) }
}

describe('GET /api/inbox', () => {
  it('lists only my unopened recipes, newest first, with the sender as a public person', async () => {
    const { sam, me, cookie } = await pair()
    const other = await addUser('g-other')
    await befriend(sam, other)
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(`faces/${sam.id}/${uuid(9)}`, sam.id).run()
    const older = await deliver(sam, [me], { title: 'Older', at: NOW - 2 * MINUTE })
    const newer = await deliver(sam, [me], { title: 'Newer', at: NOW - MINUTE })
    const watched = await deliver(sam, [me], { title: 'Watched' })
    await deliver(sam, [other], { title: 'Not mine' })
    expect((await open(cookie, watched)).status).toBe(200)

    const from = { id: sam.id, name: 'Sam', faceKey: uuid(9) }
    expect(await inbox(cookie)).toEqual([
      { id: newer, title: 'Newer', from, sentAt: NOW - MINUTE },
      { id: older, title: 'Older', from, sentAt: NOW - 2 * MINUTE },
    ])
  })

  it('shows a sender who is no longer my friend with faceKey null', async () => {
    const { sam, me, cookie } = await pair()
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(`faces/${sam.id}/${uuid(9)}`, sam.id).run()
    const id = await deliver(sam, [me])
    await removeFriendship(db, me.id, sam.id)
    expect(await inbox(cookie)).toEqual([{ id, title: 'Avocado toast', from: { id: sam.id, name: 'Sam', faceKey: null }, sentAt: NOW }])
    const body = (await (await open(cookie, id)).json()) as Opened
    expect(body.recipe.from).toEqual({ id: sam.id, name: 'Sam', faceKey: null })
  })

  it('returns at most 100 cards, the newest ones', async () => {
    const { sam, me, cookie } = await pair()
    for (let i = 0; i < 101; i++) await deliver(sam, [me], { title: `Recipe ${i}`, at: NOW - 1000 + i })
    const cards = await inbox(cookie)
    expect(cards).toHaveLength(100)
    expect(cards[0]!.title).toBe('Recipe 100')
    expect(cards.at(-1)!.title).toBe('Recipe 1')
  })

  it('needs a session', async () => {
    const res = await call('GET', '/api/inbox')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
  })
})

describe('POST /api/recipes/:id/open', () => {
  it('returns the payload once; a second open answers 404 gone', async () => {
    const { sam, me, cookie } = await pair()
    const id = await deliver(sam, [me], { servings: 2 })
    const res = await open(cookie, id)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      recipe: { title: 'Avocado toast', from: { id: sam.id, name: 'Sam', faceKey: null }, steps: plain, ingredients, servings: 2 },
    })
    expect(await count('recipes')).toBe(0)
    await expectGone(await open(cookie, id))
  })

  it('two opens at the same moment: one 200, one 404', async () => {
    const { sam, me, cookie } = await pair()
    await upload(sam, 1, 'image')
    const key = mediaObjectKey(sam.id, uuid(1))
    const id = await deliver(sam, [me], { steps: [{ ...plain[0]!, media: { key: uuid(1), type: 'image' } }], mediaKeys: [key] })
    const answers = await Promise.all([open(cookie, id), open(cookie, id)])
    expect(answers.map((r) => r.status).sort()).toEqual([200, 404])
    await expectGone(answers.find((r) => r.status === 404)!)
    expect(await count('media_grants')).toBe(1)
  })

  it("answers 404 gone for someone else's recipe, the same as one that never existed, and writes nothing", async () => {
    const { sam, me } = await pair()
    const other = await addUser('g-other')
    await upload(sam, 1, 'image')
    const id = await deliver(sam, [me], {
      steps: [{ ...plain[0]!, media: { key: uuid(1), type: 'image' } }],
      mediaKeys: [mediaObjectKey(sam.id, uuid(1))],
    })
    for (const stranger of [other, sam]) {
      const cookie = await cookieFor(stranger)
      await expectGone(await open(cookie, id))
      await expectGone(await open(cookie, UNKNOWN_ID))
      await expectGone(await open(cookie, 'not-an-id'))
    }
    expect(await count('recipes')).toBe(1)
    expect(await count('media_grants')).toBe(0)
    expect(await db.prepare('SELECT last_opened_at AS at FROM media').first()).toEqual({ at: null })
  })

  it('sets last_opened_at on the recipe\'s media and gives one grant per file, 30 minutes long', async () => {
    const { sam, me, cookie } = await pair()
    await upload(sam, 1, 'image')
    await upload(sam, 2, 'video')
    await upload(sam, 3, 'image')
    const photo = { key: uuid(1), type: 'image' }
    const video = { key: uuid(2), type: 'video' }
    const id = await deliver(sam, [me], {
      steps: [{ ...plain[0]!, media: photo }, { ...plain[0]!, media: video }, { ...plain[0]!, media: photo }, plain[0]!],
      mediaKeys: [mediaObjectKey(sam.id, uuid(1)), mediaObjectKey(sam.id, uuid(2))],
    })

    const { recipe } = (await (await open(cookie, id)).json()) as Opened
    const urls = recipe.steps.map((step) => step.media?.url)
    const grant = (n: number) => new RegExp(`^/api/media/${uuid(n)}\\?g=[A-Za-z0-9_-]{43}$`)
    expect(urls[0]).toMatch(grant(1))
    expect(urls[1]).toMatch(grant(2))
    expect(urls[2]).toBe(urls[0])
    expect(recipe.steps[3]).toEqual(plain[0])
    expect(recipe.steps.map((step) => step.media?.type)).toEqual(['image', 'video', 'image', undefined])

    const { results } = await db
      .prepare('SELECT token_hash AS hash, media_key AS key, viewer_id AS viewer, expires_at AS expiresAt FROM media_grants ORDER BY media_key')
      .all()
    expect(results).toEqual(
      await Promise.all(
        [1, 2].map(async (n) => ({
          hash: await sha256(urls[n - 1]!.split('?g=')[1]!),
          key: mediaObjectKey(sam.id, uuid(n)),
          viewer: me.id,
          expiresAt: NOW + 30 * MINUTE,
        })),
      ),
    )
    const opened = await db.prepare('SELECT last_opened_at AS at FROM media ORDER BY key').all()
    expect(opened.results).toEqual([{ at: NOW }, { at: NOW }, { at: null }])
  })

  it("leaves the other recipients' copies to be opened", async () => {
    const { sam, me, cookie } = await pair()
    const other = await addUser('g-other')
    await befriend(sam, other)
    const id = await deliver(sam, [me, other])
    expect((await open(cookie, id)).status).toBe(200)
    expect(await inbox(await cookieFor(other))).toHaveLength(1)
  })

  it('answers 404 gone when the sender was deleted', async () => {
    const { sam, me, cookie } = await pair()
    const id = await deliver(sam, [me])
    await db.prepare('DELETE FROM users WHERE id = ?').bind(sam.id).run()
    await expectGone(await open(cookie, id))
  })

  it('keeps the recipe when the grants cannot be written', async () => {
    const { sam, me, cookie } = await pair()
    await upload(sam, 1, 'image')
    const id = await deliver(sam, [me], {
      steps: [{ ...plain[0]!, media: { key: uuid(1), type: 'image' } }],
      mediaKeys: [mediaObjectKey(sam.id, uuid(1))],
    })
    await db.prepare("CREATE TRIGGER no_grants BEFORE INSERT ON media_grants BEGIN SELECT RAISE(ABORT, 'no'); END").run()
    expect((await open(cookie, id)).status).toBe(500)
    expect(await count('recipes')).toBe(1)
  })

  it('needs the app origin and a session', async () => {
    const { sam, me, cookie } = await pair()
    const id = await deliver(sam, [me])
    expect((await open(cookie, id, 'https://evil.example')).status).toBe(403)
    const res = await open(undefined, id)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(await count('recipes')).toBe(1)
  })
})
