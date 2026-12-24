import { beforeEach, describe, expect, it } from 'vitest'
import {
  areFriends,
  countFriends,
  createUser,
  findOpenInvite,
  findUserByGoogleSub,
  findUserById,
  finishOnboarding,
  requestFriendship,
  setFaceKey,
  setName,
  useInvite,
} from '../src/social/db.ts'
import { testD1 } from './d1.ts'

let db: D1Database
beforeEach(() => {
  db = testD1()
})

const addUser = (sub: string) => createUser(db, { googleSub: sub, email: `${sub}@example.com`, name: sub }, 1000)

const addInvite = (code: string, ownerId: string) =>
  db
    .prepare('INSERT INTO invites (code, owner_id, invitee_name, invitee_contact, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(code, ownerId, 'Leo', 'leo@example.com', 1000)
    .run()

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
  it('finds an unused invite, and nothing once it is used', async () => {
    const owner = await addUser('owner')
    const guest = await addUser('guest')
    await addInvite('abc', owner.id)
    expect(await findOpenInvite(db, 'abc')).toEqual({ code: 'abc', ownerId: owner.id })
    await useInvite(db, 'abc', guest.id, 2000)
    expect(await findOpenInvite(db, 'abc')).toBeNull()
    expect(await findOpenInvite(db, 'nope')).toBeNull()
  })

  it('lets only the first caller use a code', async () => {
    const owner = await addUser('owner')
    const first = await addUser('first')
    const second = await addUser('second')
    await addInvite('abc', owner.id)
    expect(await useInvite(db, 'abc', first.id, 2000)).toBe(true)
    expect(await useInvite(db, 'abc', second.id, 3000)).toBe(false)
    expect(await db.prepare('SELECT used_by, used_at FROM invites').first()).toEqual({ used_by: first.id, used_at: 2000 })
  })

  it('keeps a used code closed after the guest deletes their account', async () => {
    const owner = await addUser('owner')
    const guest = await addUser('guest')
    const other = await addUser('other')
    await addInvite('abc', owner.id)
    await useInvite(db, 'abc', guest.id, 2000)
    await db.prepare('DELETE FROM users WHERE id = ?').bind(guest.id).run()
    expect(await findOpenInvite(db, 'abc')).toBeNull()
    expect(await useInvite(db, 'abc', other.id, 3000)).toBe(false)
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
})
