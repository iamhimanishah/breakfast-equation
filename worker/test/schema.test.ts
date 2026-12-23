import { describe, expect, it } from 'vitest'
import { testD1 } from './d1.ts'

const addUser = (db: D1Database, id: string) =>
  db.prepare('INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, `sub-${id}`, `${id}@example.com`, id, 0).run()

describe('D1 schema', () => {
  it('applies the migrations and has every table', async () => {
    const { results } = await testD1().prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>()
    expect(results.map((r) => r.name)).toEqual(expect.arrayContaining(['users', 'sessions', 'invites', 'friendships', 'recipes', 'feed_items']))
  })

  it('refuses a friendship stored in the wrong order', async () => {
    const db = testD1()
    await addUser(db, 'a')
    await addUser(db, 'b')
    const insert = db.prepare("INSERT INTO friendships (user_a, user_b, status, requested_by, created_at) VALUES (?, ?, 'pending', ?, 0)")
    await expect(insert.bind('b', 'a', 'b').run()).rejects.toThrow(/CHECK constraint/)
  })

  it('deletes sessions with their user', async () => {
    const db = testD1()
    await addUser(db, 'a')
    await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind('hash', 'a', 1).run()
    await db.prepare('DELETE FROM users WHERE id = ?').bind('a').run()
    expect(await db.prepare('SELECT * FROM sessions').first()).toBeNull()
  })
})
