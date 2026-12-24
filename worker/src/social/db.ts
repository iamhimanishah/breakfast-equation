/** D1 reads and writes for the social app (tables in migrations/). */

export type User = {
  id: string
  googleSub: string
  email: string
  name: string
  faceKey: string | null
  createdAt: number
  onboardedAt: number | null
}

const USER = 'SELECT id, google_sub AS googleSub, email, name, face_key AS faceKey, created_at AS createdAt, onboarded_at AS onboardedAt FROM users'

export function findUserByGoogleSub(db: D1Database, sub: string): Promise<User | null> {
  return db.prepare(`${USER} WHERE google_sub = ?`).bind(sub).first<User>()
}

export function findUserById(db: D1Database, id: string): Promise<User | null> {
  return db.prepare(`${USER} WHERE id = ?`).bind(id).first<User>()
}

export async function createUser(
  db: D1Database,
  u: { googleSub: string; email: string; name: string },
  now: number,
): Promise<User> {
  const user: User = { id: crypto.randomUUID(), ...u, faceKey: null, createdAt: now, onboardedAt: null }
  await db
    .prepare('INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(user.id, user.googleSub, user.email, user.name, now)
    .run()
  return user
}

export async function setName(db: D1Database, userId: string, name: string): Promise<void> {
  await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, userId).run()
}

export async function finishOnboarding(db: D1Database, userId: string, name: string, now: number): Promise<void> {
  await db.prepare('UPDATE users SET name = ?, onboarded_at = ? WHERE id = ?').bind(name, now, userId).run()
}

/** Returns the key it replaced. The batch is one transaction, so no other write lands between the two. */
export async function setFaceKey(db: D1Database, userId: string, key: string | null): Promise<string | null> {
  const [before] = await db.batch<{ faceKey: string | null }>([
    db.prepare('SELECT face_key AS faceKey FROM users WHERE id = ?').bind(userId),
    db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(key, userId),
  ])
  return before.results[0]?.faceKey ?? null
}

export async function deleteUser(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run()
}

/** An invite nobody has used yet. */
export function findOpenInvite(db: D1Database, code: string): Promise<{ code: string; ownerId: string } | null> {
  return db
    .prepare('SELECT code, owner_id AS ownerId FROM invites WHERE code = ? AND used_at IS NULL')
    .bind(code)
    .first<{ code: string; ownerId: string }>()
}

/** Claims an invite in one statement, so only one caller can get true for a code. */
export async function useInvite(db: D1Database, code: string, userId: string, now: number): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ? AND used_at IS NULL')
    .bind(userId, now, code)
    .run()
  return meta.changes > 0
}

/** One row per pair, smaller id first. Does nothing if the pair already has a row. */
export async function requestFriendship(db: D1Database, from: string, to: string, now: number): Promise<void> {
  const [a, b] = from < to ? [from, to] : [to, from]
  await db
    .prepare(
      `INSERT INTO friendships (user_a, user_b, status, requested_by, created_at)
       VALUES (?, ?, 'pending', ?, ?) ON CONFLICT (user_a, user_b) DO NOTHING`,
    )
    .bind(a, b, from, now)
    .run()
}

/** Accepted friendships only. False for a === b, which the table cannot hold. */
export async function areFriends(db: D1Database, a: string, b: string): Promise<boolean> {
  const [low, high] = a < b ? [a, b] : [b, a]
  const row = await db
    .prepare("SELECT 1 FROM friendships WHERE user_a = ? AND user_b = ? AND status = 'accepted'")
    .bind(low, high)
    .first()
  return row !== null
}

export async function countFriends(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM friendships WHERE (user_a = ? OR user_b = ?) AND status = 'accepted'")
    .bind(userId, userId)
    .first<{ n: number }>()
  return row?.n ?? 0
}
