import { beforeEach, describe, expect, it } from 'vitest'
import {
  acceptRequest,
  addFeedItem,
  areFriends,
  cancelInvite,
  countFriends,
  countRequests,
  createInvite,
  createUser,
  findUserByGoogleSub,
  findUserById,
  finishOnboarding,
  isInviteExpired,
  listFeed,
  listFriends,
  listOpenInvites,
  listRequests,
  removeFriendship,
  setFaceKey,
  setName,
  signUpWithInvite,
} from '../src/social/db.ts'
import { testD1 } from './d1.ts'
import { requestFriendship } from './helpers.ts'

let db: D1Database
beforeEach(() => {
  db = testD1()
})

const addUser = (sub: string) => createUser(db, { googleSub: sub, email: `${sub}@example.com`, name: sub }, 1000)

const DAY = 86_400_000
const FOURTEEN_DAYS = 14 * DAY

/** An invite made at `createdAt` that expires 14 days later unless `expiresAt` says otherwise. */
const addInvite = (code: string, ownerId: string, createdAt = 1000, expiresAt = createdAt + FOURTEEN_DAYS) =>
  db
    .prepare('INSERT INTO invites (code, owner_id, invitee_name, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(code, ownerId, 'Leo', createdAt, expiresAt)
    .run()

const spend = (code: string, userId: string, at: number) =>
  db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').bind(userId, at, code).run()

const rows = async (table: string) => (await db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()).results

describe('users', () => {
  it('finds a created user by Google sub and by id', async () => {
    const user = await addUser('maya')
    expect(user).toEqual({
      id: expect.any(String),
      googleSub: 'maya',
      email: 'maya@example.com',
      name: 'maya',
      faceKey: null,
      createdAt: 1000,
      onboardedAt: null,
    })
    expect(await findUserByGoogleSub(db, 'maya')).toEqual(user)
    expect(await findUserById(db, user.id)).toEqual(user)
  })

  it('returns null for an unknown user', async () => {
    expect(await findUserByGoogleSub(db, 'nobody')).toBeNull()
    expect(await findUserById(db, 'nobody')).toBeNull()
  })
})

describe('profile', () => {
  it('sets the name without finishing onboarding', async () => {
    const user = await addUser('maya')
    await setName(db, user.id, 'Maya R')
    expect(await findUserById(db, user.id)).toEqual({ ...user, name: 'Maya R' })
  })

  it('finishes onboarding with the name and time, for that user only', async () => {
    const user = await addUser('maya')
    const other = await addUser('leo')
    await finishOnboarding(db, user.id, 'Maya R', 2000)
    expect(await findUserById(db, user.id)).toEqual({ ...user, name: 'Maya R', onboardedAt: 2000 })
    expect(await findUserById(db, other.id)).toEqual(other)
  })

  it('returns the previous face key when setting or clearing it', async () => {
    const user = await addUser('maya')
    const other = await addUser('leo')
    expect(await setFaceKey(db, user.id, 'one')).toBeNull()
    expect(await setFaceKey(db, user.id, 'two')).toBe('one')
    expect((await findUserById(db, user.id))?.faceKey).toBe('two')
    expect(await setFaceKey(db, user.id, null)).toBe('two')
    expect((await findUserById(db, user.id))?.faceKey).toBeNull()
    expect((await findUserById(db, other.id))?.faceKey).toBeNull()
  })

  it('returns null when setting the face key of an unknown user', async () => {
    expect(await setFaceKey(db, 'nobody', 'one')).toBeNull()
  })
})

describe('invites', () => {
  it('creates an invite with a 22-character base64url code that expires in 14 days', async () => {
    const owner = await addUser('owner')
    const invite = (await createInvite(db, owner.id, 'Leo', 5000))!
    expect(invite).toEqual({ code: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/), inviteeName: 'Leo', createdAt: 5000, expiresAt: 5000 + FOURTEEN_DAYS })
    expect(await rows('invites')).toEqual([
      { code: invite.code, owner_id: owner.id, invitee_name: 'Leo', used_by: null, used_at: null, created_at: 5000, expires_at: 5000 + FOURTEEN_DAYS },
    ])
  })

  it('never repeats a code in 1000 invites', async () => {
    const owner = await addUser('owner')
    const codes = new Set<string>()
    for (let i = 0; i < 1000; i++) {
      codes.add((await createInvite(db, owner.id, 'Leo', 5000))!.code)
      await db.prepare('DELETE FROM invites').run() // stay under the cap of open invites
    }
    expect(codes.size).toBe(1000)
  })

  it('lists only the owner\'s unused, unexpired invites, newest first', async () => {
    const owner = await addUser('owner')
    const other = await addUser('other')
    const guest = await addUser('guest')
    const now = 10 * DAY
    await addInvite('older', owner.id, now - 2 * DAY)
    await addInvite('newer', owner.id, now - DAY)
    await addInvite('used', owner.id, now - DAY)
    await spend('used', guest.id, now - 1)
    await addInvite('expired', owner.id, now - FOURTEEN_DAYS)
    await addInvite('theirs', other.id, now - DAY)
    expect(await listOpenInvites(db, owner.id, now)).toEqual([
      { code: 'newer', inviteeName: 'Leo', createdAt: now - DAY, expiresAt: now - DAY + FOURTEEN_DAYS },
      { code: 'older', inviteeName: 'Leo', createdAt: now - 2 * DAY, expiresAt: now - 2 * DAY + FOURTEEN_DAYS },
    ])
  })

  it('cancels only its owner\'s unused invite', async () => {
    const owner = await addUser('owner')
    const other = await addUser('other')
    const guest = await addUser('guest')
    await addInvite('open', owner.id)
    await addInvite('used', owner.id)
    await spend('used', guest.id, 2000)
    expect(await cancelInvite(db, other.id, 'open')).toBe(false)
    expect(await cancelInvite(db, owner.id, 'used')).toBe(false)
    expect(await cancelInvite(db, owner.id, 'nope')).toBe(false)
    expect((await rows('invites')).map((r) => r.code)).toEqual(['open', 'used'])
    expect(await cancelInvite(db, owner.id, 'open')).toBe(true)
    expect((await rows('invites')).map((r) => r.code)).toEqual(['used'])
  })

  it('calls only an unused code past its expiry expired', async () => {
    const owner = await addUser('owner')
    const guest = await addUser('guest')
    await addInvite('abc', owner.id, 1000)
    await addInvite('spent', owner.id, 1000)
    await spend('spent', guest.id, 2000)
    const later = 1000 + FOURTEEN_DAYS
    expect(await isInviteExpired(db, 'abc', later - 1)).toBe(false)
    expect(await isInviteExpired(db, 'abc', later)).toBe(true)
    expect(await isInviteExpired(db, 'spent', later)).toBe(false)
    expect(await isInviteExpired(db, 'nope', later)).toBe(false)
  })
})

describe('signUpWithInvite', () => {
  const maya = { googleSub: 'g-maya', email: 'maya@example.com', name: 'Maya' }

  it('creates the user, spends the invite and asks its owner to be friends', async () => {
    const owner = await addUser('owner')
    await addInvite('abc', owner.id)
    const user = await signUpWithInvite(db, maya, 'abc', 5000)
    expect(user).toEqual({ id: expect.any(String), ...maya, faceKey: null, createdAt: 5000, onboardedAt: null })
    expect(await findUserById(db, user!.id)).toEqual(user)
    expect(await db.prepare('SELECT used_by, used_at FROM invites').first()).toEqual({ used_by: user!.id, used_at: 5000 })
    const [a, b] = [owner.id, user!.id].sort()
    expect(await rows('friendships')).toEqual([{ user_a: a, user_b: b, status: 'pending', requested_by: user!.id, created_at: 5000, accepted_at: null }])
  })

  it.each([
    ['expired', 1000 + FOURTEEN_DAYS],
    ['unknown', 2000],
    ['used', 2000],
  ])('returns null for an %s code and changes nothing', async (kind, now) => {
    const owner = await addUser('owner')
    const guest = await addUser('guest')
    await addInvite('abc', owner.id, 1000)
    if (kind === 'used') await spend('abc', guest.id, 1500)
    const before = await Promise.all(['users', 'invites', 'friendships'].map(rows))
    expect(await signUpWithInvite(db, maya, kind === 'unknown' ? 'nope' : 'abc', now)).toBeNull()
    expect(await Promise.all(['users', 'invites', 'friendships'].map(rows))).toEqual(before)
  })

  it('makes exactly one user when two people use one code', async () => {
    const owner = await addUser('owner')
    await addInvite('abc', owner.id)
    const results = await Promise.all([
      signUpWithInvite(db, maya, 'abc', 5000),
      signUpWithInvite(db, { googleSub: 'g-leo', email: 'leo@example.com', name: 'Leo' }, 'abc', 5000),
    ])
    expect(results.filter((u) => u !== null)).toHaveLength(1)
    expect((await rows('users')).length).toBe(2)
    expect((await rows('friendships')).length).toBe(1)
  })

  it('rolls everything back when the Google account already has a user', async () => {
    const owner = await addUser('owner')
    await addUser('g-maya')
    await addInvite('abc', owner.id)
    const before = await Promise.all(['users', 'invites', 'friendships'].map(rows))
    await expect(signUpWithInvite(db, maya, 'abc', 5000)).rejects.toThrow(/UNIQUE constraint failed: users.google_sub/)
    expect(await Promise.all(['users', 'invites', 'friendships'].map(rows))).toEqual(before)
  })
})

describe('friendships', () => {
  it('stores the pair sorted and ignores a second request', async () => {
    for (const id of ['a', 'b']) {
      await db
        .prepare('INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(id, id, `${id}@example.com`, id, 1000)
        .run()
    }
    const rows = async () => (await db.prepare('SELECT * FROM friendships').all()).results
    const stored = { user_a: 'a', user_b: 'b', status: 'pending', requested_by: 'b', created_at: 2000, accepted_at: null }
    await requestFriendship(db, 'b', 'a', 2000)
    expect(await rows()).toEqual([stored])
    await requestFriendship(db, 'a', 'b', 3000)
    expect(await rows()).toEqual([stored])
  })
})

describe('friend lookups', () => {
  const accept = (x: string, y: string) =>
    db.prepare("UPDATE friendships SET status = 'accepted' WHERE user_a = ? AND user_b = ?").bind(...[x, y].sort()).run()

  it('counts only accepted friendships, in either order', async () => {
    const [me, first, second, pending, stranger] = await Promise.all(['me', 'first', 'second', 'pending', 'stranger'].map(addUser))
    for (const friend of [first, second]) {
      await requestFriendship(db, me.id, friend.id, 2000)
      await accept(me.id, friend.id)
    }
    await requestFriendship(db, pending.id, me.id, 2000)

    for (const friend of [first, second]) {
      expect(await areFriends(db, me.id, friend.id)).toBe(true)
      expect(await areFriends(db, friend.id, me.id)).toBe(true)
    }
    expect(await areFriends(db, me.id, pending.id)).toBe(false)
    expect(await areFriends(db, pending.id, me.id)).toBe(false)
    expect(await areFriends(db, me.id, stranger.id)).toBe(false)
    expect(await areFriends(db, me.id, me.id)).toBe(false)
    expect(await countFriends(db, me.id)).toBe(2)
    expect(await countFriends(db, first.id)).toBe(1)
    expect(await countFriends(db, pending.id)).toBe(0)
  })

  it('lists accepted friends by name and incoming requests newest first', async () => {
    const me = await addUser('me')
    const zoe = await createUser(db, { googleSub: 'zoe', email: 'z@example.com', name: 'Zoe' }, 1000)
    const ann = await createUser(db, { googleSub: 'ann', email: 'a@example.com', name: 'Ann' }, 1000)
    const early = await createUser(db, { googleSub: 'early', email: 'e@example.com', name: 'Early' }, 1000)
    const late = await createUser(db, { googleSub: 'late', email: 'l@example.com', name: 'Late' }, 1000)
    const asked = await addUser('asked')
    for (const friend of [zoe, ann]) {
      await requestFriendship(db, me.id, friend.id, 2000)
      await accept(me.id, friend.id)
    }
    await requestFriendship(db, early.id, me.id, 2000)
    await requestFriendship(db, late.id, me.id, 3000)
    await requestFriendship(db, me.id, asked.id, 4000)
    await setFaceKey(db, ann.id, 'faces/ann/1.webp')
    expect(await listFriends(db, me.id)).toEqual([
      { id: ann.id, name: 'Ann', faceKey: 'faces/ann/1.webp' },
      { id: zoe.id, name: 'Zoe', faceKey: null },
    ])
    expect(await listRequests(db, me.id)).toEqual([
      { id: late.id, name: 'Late', faceKey: null },
      { id: early.id, name: 'Early', faceKey: null },
    ])
    expect(await countRequests(db, me.id)).toBe(2)
    expect(await countRequests(db, asked.id)).toBe(1)
    expect(await countRequests(db, zoe.id)).toBe(0)
  })
})

describe('accepting and removing', () => {
  it('lets only the person who did not request accept, once', async () => {
    const [asker, asked, stranger] = await Promise.all(['asker', 'asked', 'stranger'].map(addUser))
    await requestFriendship(db, asker.id, asked.id, 2000)
    expect(await acceptRequest(db, asker.id, asked.id, 3000)).toBe(false)
    expect(await acceptRequest(db, stranger.id, asker.id, 3000)).toBe(false)
    expect(await areFriends(db, asker.id, asked.id)).toBe(false)
    expect(await acceptRequest(db, asked.id, asker.id, 3000)).toBe(true)
    expect(await db.prepare('SELECT status, accepted_at FROM friendships').first()).toEqual({ status: 'accepted', accepted_at: 3000 })
    expect(await acceptRequest(db, asked.id, asker.id, 4000)).toBe(false)
    expect(await db.prepare('SELECT accepted_at FROM friendships').first()).toEqual({ accepted_at: 3000 })
  })

  it('removes a pending or accepted pair from either side', async () => {
    const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(addUser))
    await requestFriendship(db, a.id, b.id, 2000)
    await requestFriendship(db, a.id, c.id, 2000)
    await acceptRequest(db, c.id, a.id, 3000)
    expect(await removeFriendship(db, b.id, a.id)).toBe(true)
    expect(await removeFriendship(db, a.id, c.id)).toBe(true)
    expect(await removeFriendship(db, a.id, c.id)).toBe(false)
    expect(await rows('friendships')).toEqual([])
  })
})

describe('listFeed', () => {
  const post = (id: string, senderId: string, createdAt: number) =>
    db
      .prepare('INSERT INTO feed_items (id, sender_id, title, recipient_count, created_at) VALUES (?, ?, ?, 1, ?)')
      .bind(id, senderId, `title ${id}`, createdAt)
      .run()

  /** `from` asks at 1000 and `to` accepts at `at`. */
  const befriend = async (from: string, to: string, at: number) => {
    await requestFriendship(db, from, to, 1000)
    await acceptRequest(db, to, from, at)
  }

  const ids = async (viewerId: string, before?: { createdAt: number; id: string }, limit = 30) =>
    (await listFeed(db, viewerId, { before, limit })).map((row) => row.id)

  it("returns the viewer's own item with its sender, title and count", async () => {
    const me = await addUser('me')
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind('faces/raw-key', me.id).run()
    await addFeedItem(db, me.id, 'Oat bowl', 3, 5000)
    expect(await listFeed(db, me.id, { limit: 30 })).toEqual([
      { id: expect.any(String), sender: { id: me.id, name: 'me', faceKey: 'faces/raw-key' }, title: 'Oat bowl', recipientCount: 3, createdAt: 5000 },
    ])
  })

  it("shows an accepted friend's items from the moment of acceptance, whoever asked", async () => {
    const me = await addUser('me')
    const asked = await addUser('asked')
    const asker = await addUser('asker')
    await befriend(me.id, asked.id, 2000)
    await befriend(asker.id, me.id, 2000)
    await post('at-acceptance', asked.id, 2000)
    await post('after', asker.id, 3000)
    expect(await ids(me.id)).toEqual(['after', 'at-acceptance'])
  })

  it('hides an item made before acceptance', async () => {
    const me = await addUser('me')
    const friend = await addUser('friend')
    await befriend(me.id, friend.id, 2000)
    await post('early', friend.id, 1999)
    expect(await ids(me.id)).toEqual([])
  })

  it.each(['mine', 'theirs'])('hides a pending friend, request %s', async (whose) => {
    const me = await addUser('me')
    const other = await addUser('other')
    await (whose === 'mine' ? requestFriendship(db, me.id, other.id, 1000) : requestFriendship(db, other.id, me.id, 1000))
    await post('pending', other.id, 3000)
    expect(await ids(me.id)).toEqual([])
  })

  it('hides a stranger, even one who is friends with a friend', async () => {
    const me = await addUser('me')
    const friend = await addUser('friend')
    const stranger = await addUser('stranger')
    await befriend(me.id, friend.id, 2000)
    await befriend(friend.id, stranger.id, 2000)
    await post('stranger', stranger.id, 3000)
    expect(await ids(me.id)).toEqual([])
  })

  it('hides a removed friend', async () => {
    const me = await addUser('me')
    const friend = await addUser('friend')
    await befriend(me.id, friend.id, 2000)
    await post('gone', friend.id, 3000)
    expect(await ids(me.id)).toEqual(['gone'])
    await removeFriendship(db, me.id, friend.id)
    expect(await ids(me.id)).toEqual([])
  })

  it('orders by time then id, and a cursor splits equal timestamps without repeats', async () => {
    const me = await addUser('me')
    const friend = await addUser('friend')
    await befriend(me.id, friend.id, 2000)
    await post('b', me.id, 3000)
    await post('a', friend.id, 3000)
    await post('c', friend.id, 3000)
    await post('old', me.id, 2500)
    await post('new', friend.id, 4000)
    expect(await ids(me.id)).toEqual(['new', 'c', 'b', 'a', 'old'])
    expect(await ids(me.id, undefined, 2)).toEqual(['new', 'c'])
    expect(await ids(me.id, { createdAt: 3000, id: 'c' }, 2)).toEqual(['b', 'a'])
    expect(await ids(me.id, { createdAt: 3000, id: 'a' }, 2)).toEqual(['old'])
  })
})
