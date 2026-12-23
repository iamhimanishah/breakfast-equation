import { beforeEach, describe, expect, it } from 'vitest'
import {
  createUser,
  findOpenInvite,
  findUserByGoogleSub,
  findUserById,
  requestFriendship,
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
    })
    expect(await findUserByGoogleSub(db, 'maya')).toEqual(user)
    expect(await findUserById(db, user.id)).toEqual(user)
  })

  it('returns null for an unknown user', async () => {
    expect(await findUserByGoogleSub(db, 'nobody')).toBeNull()
    expect(await findUserById(db, 'nobody')).toBeNull()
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
