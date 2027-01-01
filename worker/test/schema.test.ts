import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { testD1 } from './d1.ts'

const addUser = (db: D1Database, id: string) =>
  db.prepare('INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, `sub-${id}`, `${id}@example.com`, id, 0).run()

describe('D1 schema', () => {
  it('applies the migrations and has every table', async () => {
    const { results } = await testD1().prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>()
    expect(results.map((r) => r.name)).toEqual(
      expect.arrayContaining(['users', 'sessions', 'invites', 'friendships', 'recipes', 'feed_items', 'media', 'recipe_media', 'media_grants', 'cleanup_state']),
    )
  })

  it('has what the inbox needs: a last opening on media, media grants, and indexes for both and for sessions', async () => {
    const db = testD1()
    const columns = async (table: string) => (await db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all<{ name: string }>()).results.map((r) => r.name)
    expect(await columns('media')).toContain('last_opened_at')
    expect(await columns('media_grants')).toEqual(['token_hash', 'media_key', 'viewer_id', 'expires_at'])
    const { results } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all<{ name: string }>()
    expect(results.map((r) => r.name)).toEqual(expect.arrayContaining(['sessions_user', 'media_grants_expiry', 'media_grants_key', 'media_grants_viewer']))
  })

  it('has one row per name for what the cleanup keeps between runs', async () => {
    const db = testD1()
    const insert = db.prepare("INSERT INTO cleanup_state (name, value) VALUES ('n', ?)")
    await insert.bind('a').run()
    await expect(insert.bind('b').run()).rejects.toThrow(/UNIQUE constraint/)
    await expect(db.prepare("INSERT INTO cleanup_state (name) VALUES ('m')").run()).rejects.toThrow(/NOT NULL constraint/)
  })

  it('leaves users who signed up before onboarding with onboarded_at NULL', () => {
    const migration = (name: string) => readFileSync(join(import.meta.dirname, '../migrations', name), 'utf8')
    const db = new DatabaseSync(':memory:')
    db.exec(migration('0001_social.sql'))
    db.exec("INSERT INTO users (id, google_sub, email, name, created_at) VALUES ('a', 'sub-a', 'a@example.com', 'a', 0)")
    db.exec(migration('0002_onboarding.sql'))
    expect({ ...db.prepare('SELECT onboarded_at FROM users').get() }).toEqual({ onboarded_at: null })
  })

  it('drops invite contacts and gives existing invites 14 days from when they were made', () => {
    const migration = (name: string) => readFileSync(join(import.meta.dirname, '../migrations', name), 'utf8')
    const db = new DatabaseSync(':memory:')
    db.exec(migration('0001_social.sql'))
    db.exec(migration('0002_onboarding.sql'))
    db.exec("INSERT INTO users (id, google_sub, email, name, created_at) VALUES ('a', 'sub-a', 'a@example.com', 'a', 0)")
    db.exec("INSERT INTO invites (code, owner_id, invitee_name, invitee_contact, created_at) VALUES ('open', 'a', 'Leo', 'leo@example.com', 5000)")
    db.exec("INSERT INTO invites (code, owner_id, invitee_name, invitee_contact, used_by, used_at, created_at) VALUES ('used', 'a', 'Mo', 'mo@example.com', 'a', 6000, 5000)")
    db.exec(migration('0003_invites.sql'))
    expect(db.prepare('SELECT * FROM invites ORDER BY code').all().map((row) => ({ ...row }))).toEqual([
      { code: 'open', owner_id: 'a', invitee_name: 'Leo', used_by: null, used_at: null, created_at: 5000, expires_at: 5000 + 14 * 86_400_000 },
      { code: 'used', owner_id: 'a', invitee_name: 'Mo', used_by: 'a', used_at: 6000, created_at: 5000, expires_at: 5000 + 14 * 86_400_000 },
    ])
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

  it('refuses a friendship requested by someone outside the pair', async () => {
    const db = testD1()
    for (const id of ['a', 'b', 'c']) await addUser(db, id)
    const insert = db.prepare("INSERT INTO friendships (user_a, user_b, status, requested_by, created_at) VALUES ('a', 'b', 'pending', 'c', 0)")
    await expect(insert.run()).rejects.toThrow(/CHECK constraint/)
  })

  it.each(['sender', 'recipient'])('deletes a recipe with its %s', async (who) => {
    const db = testD1()
    await addUser(db, 'sender')
    await addUser(db, 'recipient')
    await db.prepare("INSERT INTO recipes (id, sender_id, recipient_id, title, payload, created_at) VALUES ('r', 'sender', 'recipient', 'Oats', '{}', 0)").run()
    await db.prepare('DELETE FROM users WHERE id = ?').bind(who).run()
    expect(await db.prepare('SELECT * FROM recipes').first()).toBeNull()
  })

  it('deletes feed items with their sender', async () => {
    const db = testD1()
    await addUser(db, 'a')
    await db.prepare("INSERT INTO feed_items (id, sender_id, title, recipient_count, created_at) VALUES ('f', 'a', 'Oats', 1, 0)").run()
    await db.prepare('DELETE FROM users WHERE id = ?').bind('a').run()
    expect(await db.prepare('SELECT * FROM feed_items').first()).toBeNull()
  })

  const addMediaRow = (db: D1Database, kind = 'image') =>
    db.prepare("INSERT INTO media (key, owner_id, kind, content_type, bytes, created_at) VALUES ('media/a/m', 'a', ?, 'image/jpeg', 1, 0)").bind(kind).run()

  it('deletes media links with their recipe, and media with their owner', async () => {
    const db = testD1()
    await addUser(db, 'a')
    await addUser(db, 'b')
    await addMediaRow(db)
    await db.prepare("INSERT INTO recipes (id, sender_id, recipient_id, title, payload, created_at) VALUES ('r', 'a', 'b', 'Oats', '{}', 0)").run()
    await db.prepare("INSERT INTO recipe_media (recipe_id, media_key) VALUES ('r', 'media/a/m')").run()
    await db.prepare("DELETE FROM recipes WHERE id = 'r'").run()
    expect(await db.prepare('SELECT * FROM recipe_media').first()).toBeNull()
    expect(await db.prepare('SELECT key FROM media').first()).toEqual({ key: 'media/a/m' })
    await db.prepare("DELETE FROM users WHERE id = 'a'").run()
    expect(await db.prepare('SELECT * FROM media').first()).toBeNull()
  })

  it('refuses a media kind other than image or video', async () => {
    const db = testD1()
    await addUser(db, 'a')
    await expect(addMediaRow(db, 'audio')).rejects.toThrow(/CHECK constraint/)
  })

  const insertUser = 'INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, 0)'

  it('commits a batch and reports each change count', async () => {
    const db = testD1()
    const insert = db.prepare(insertUser)
    const results = await db.batch([insert.bind('a', 'sub-a', 'a@example.com', 'a'), insert.bind('b', 'sub-b', 'b@example.com', 'b')])
    expect(results.map((r) => r.meta.changes)).toEqual([1, 1])
    expect((await db.prepare('SELECT id FROM users ORDER BY id').all()).results).toEqual([{ id: 'a' }, { id: 'b' }])
  })

  it('rolls the whole batch back when one statement fails', async () => {
    const db = testD1()
    const insert = db.prepare(insertUser)
    // The second row repeats google_sub, which is UNIQUE.
    const batch = db.batch([insert.bind('a', 'sub', 'a@example.com', 'a'), insert.bind('b', 'sub', 'b@example.com', 'b')])
    await expect(batch).rejects.toThrow(/UNIQUE constraint/)
    expect(await db.prepare('SELECT * FROM users').first()).toBeNull()
  })
})
