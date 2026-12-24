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

/** How long an invite link works. */
export const INVITE_DAYS = 14
const INVITE_MS = INVITE_DAYS * 86_400_000
/** The most unused, unexpired invites one person can have. */
export const MAX_OPEN_INVITES = 20

export type Invite = { code: string; inviteeName: string; createdAt: number; expiresAt: number }

/** Another person as any response may show them. `faceKey` is the raw R2 key; the API maps it. */
export type Person = { id: string; name: string; faceKey: string | null }

const OPEN_INVITE = 'SELECT 1 FROM invites WHERE code = ? AND used_at IS NULL AND expires_at > ?'

/** 16 random bytes as base64url without padding: 22 characters. */
function inviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Null, and nothing written, when the owner already has MAX_OPEN_INVITES. One statement, so parallel calls cannot pass the cap. */
export async function createInvite(db: D1Database, ownerId: string, inviteeName: string, now: number): Promise<Invite | null> {
  const invite: Invite = { code: inviteCode(), inviteeName, createdAt: now, expiresAt: now + INVITE_MS }
  const { meta } = await db
    .prepare(
      `INSERT INTO invites (code, owner_id, invitee_name, created_at, expires_at) SELECT ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM invites WHERE owner_id = ? AND used_at IS NULL AND expires_at > ?) < ?`,
    )
    .bind(invite.code, ownerId, inviteeName, now, invite.expiresAt, ownerId, now, MAX_OPEN_INVITES)
    .run()
  return meta.changes > 0 ? invite : null
}

/** The owner's unused, unexpired invites, newest first. */
export async function listOpenInvites(db: D1Database, ownerId: string, now: number): Promise<Invite[]> {
  const { results } = await db
    .prepare(
      `SELECT code, invitee_name AS inviteeName, created_at AS createdAt, expires_at AS expiresAt FROM invites
       WHERE owner_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC, code`,
    )
    .bind(ownerId, now)
    .all<Invite>()
  return results
}

/** Deletes an unused invite, only for its owner. */
export async function cancelInvite(db: D1Database, ownerId: string, code: string): Promise<boolean> {
  const { meta } = await db.prepare('DELETE FROM invites WHERE code = ? AND owner_id = ? AND used_at IS NULL').bind(code, ownerId).run()
  return meta.changes > 0
}

/** True only for an unused code past its expiry. Unknown, used and cancelled (deleted) codes are false. */
export async function isInviteExpired(db: D1Database, code: string, now: number): Promise<boolean> {
  const row = await db.prepare('SELECT 1 FROM invites WHERE code = ? AND used_at IS NULL AND expires_at <= ?').bind(code, now).first()
  return row !== null
}

/**
 * Creates the user, spends the invite and asks its owner to be friends, in one batch (one transaction).
 * Each statement runs only if the one before it took effect: the user only while the code is open and
 * unexpired, the claim only while the code is still open and the user exists, and the friendship only
 * once this user holds the code. So a code that is not open inserts nothing and returns null.
 * A user who already has this Google account makes the insert fail on UNIQUE(google_sub), which
 * rolls the whole batch back and throws; the caller looks that account up instead.
 */
export async function signUpWithInvite(
  db: D1Database,
  who: { googleSub: string; email: string; name: string },
  code: string,
  now: number,
): Promise<User | null> {
  const id = crypto.randomUUID()
  const results = await db.batch<User>([
    db
      .prepare(`INSERT INTO users (id, google_sub, email, name, created_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (${OPEN_INVITE})`)
      .bind(id, who.googleSub, who.email, who.name, now, code, now),
    db
      .prepare(
        `UPDATE invites SET used_by = ?, used_at = ?
         WHERE code = ? AND used_at IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM users WHERE id = ?)`,
      )
      .bind(id, now, code, now, id),
    db
      .prepare(
        `INSERT INTO friendships (user_a, user_b, status, requested_by, created_at)
         SELECT min(owner_id, ?), max(owner_id, ?), 'pending', ?, ? FROM invites WHERE code = ? AND used_by = ?`,
      )
      .bind(id, id, id, now, code, id),
    db.prepare(`${USER} WHERE id = ?`).bind(id),
  ])
  return results[3]?.results[0] ?? null
}

/**
 * An existing user who opens someone else's open invite spends it and asks its owner to be friends,
 * in one batch (one transaction), but only while the pair has no friendship row. The claim runs only
 * then, and the request only for the invite this user spent at `now`, so a code that is not open, the
 * user's own code, or a pair that already has a row writes nothing and leaves the invite as it was.
 */
export async function befriendWithInvite(db: D1Database, userId: string, code: string, now: number): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE invites SET used_by = ?, used_at = ?
         WHERE code = ? AND used_at IS NULL AND expires_at > ? AND owner_id <> ?
         AND NOT EXISTS (SELECT 1 FROM friendships WHERE user_a = min(invites.owner_id, ?) AND user_b = max(invites.owner_id, ?))`,
      )
      .bind(userId, now, code, now, userId, userId, userId),
    db
      .prepare(
        `INSERT INTO friendships (user_a, user_b, status, requested_by, created_at)
         SELECT min(owner_id, ?), max(owner_id, ?), 'pending', ?, ? FROM invites WHERE code = ? AND used_by = ? AND used_at = ?
         ON CONFLICT (user_a, user_b) DO NOTHING`,
      )
      .bind(userId, userId, userId, now, code, userId, now),
  ])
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

const PERSON = 'SELECT u.id, u.name, u.face_key AS faceKey FROM friendships f JOIN users u'
const OTHER = 'u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END'

/** Accepted friends, by name. */
export async function listFriends(db: D1Database, userId: string): Promise<Person[]> {
  const { results } = await db
    .prepare(`${PERSON} ON ${OTHER} WHERE (f.user_a = ? OR f.user_b = ?) AND f.status = 'accepted' ORDER BY u.name, u.id`)
    .bind(userId, userId, userId)
    .all<Person>()
  return results
}

/** Pending requests the other person made, newest first. */
export async function listRequests(db: D1Database, userId: string): Promise<Person[]> {
  const { results } = await db
    .prepare(
      `${PERSON} ON ${OTHER} WHERE (f.user_a = ? OR f.user_b = ?) AND f.status = 'pending' AND f.requested_by <> ?
       ORDER BY f.created_at DESC, u.id`,
    )
    .bind(userId, userId, userId, userId)
    .all<Person>()
  return results
}

export async function countRequests(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM friendships WHERE (user_a = ? OR user_b = ?) AND status = 'pending' AND requested_by <> ?")
    .bind(userId, userId, userId)
    .first<{ n: number }>()
  return row?.n ?? 0
}

/** Only the person who did not request can accept, and only while the request is pending. */
export async function acceptRequest(db: D1Database, userId: string, otherId: string, now: number): Promise<boolean> {
  const [a, b] = userId < otherId ? [userId, otherId] : [otherId, userId]
  const { meta } = await db
    .prepare("UPDATE friendships SET status = 'accepted', accepted_at = ? WHERE user_a = ? AND user_b = ? AND status = 'pending' AND requested_by = ?")
    .bind(now, a, b, otherId)
    .run()
  return meta.changes > 0
}

/** Deletes the pair's row, pending or accepted: decline and remove are both this. */
export async function removeFriendship(db: D1Database, userId: string, otherId: string): Promise<boolean> {
  const [a, b] = userId < otherId ? [userId, otherId] : [otherId, userId]
  const { meta } = await db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?').bind(a, b).run()
  return meta.changes > 0
}
