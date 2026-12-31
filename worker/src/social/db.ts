/** D1 reads and writes for the social app (tables in migrations/). */

import type { MediaKind } from './media.ts'
import { randomToken, sha256 } from './token.ts'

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
 * True when it wrote the request.
 */
export async function befriendWithInvite(db: D1Database, userId: string, code: string, now: number): Promise<boolean> {
  const [, request] = await db.batch([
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
  return (request?.meta.changes ?? 0) > 0
}

/** An invite's owner and state, for telling apart why a link did nothing. Null for an unknown or cancelled code. */
export function findInvite(
  db: D1Database,
  code: string,
): Promise<{ ownerId: string; usedBy: string | null; usedAt: number | null; expiresAt: number } | null> {
  return db.prepare('SELECT owner_id AS ownerId, used_by AS usedBy, used_at AS usedAt, expires_at AS expiresAt FROM invites WHERE code = ?').bind(code).first()
}

/** The pair's friendship status, or null when they have no row. */
export async function friendshipStatus(db: D1Database, a: string, b: string): Promise<'pending' | 'accepted' | null> {
  const [low, high] = a < b ? [a, b] : [b, a]
  const row = await db.prepare('SELECT status FROM friendships WHERE user_a = ? AND user_b = ?').bind(low, high).first<{ status: 'pending' | 'accepted' }>()
  return row?.status ?? null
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

/** Pending requests this user made, newest first. */
export async function listSent(db: D1Database, userId: string): Promise<Person[]> {
  const { results } = await db
    .prepare(
      `${PERSON} ON ${OTHER} WHERE (f.user_a = ? OR f.user_b = ?) AND f.status = 'pending' AND f.requested_by = ?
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

export type FeedRow = { id: string; sender: Person; title: string; recipientCount: number; createdAt: number }

const INSERT_FEED_ITEM = 'INSERT INTO feed_items (id, sender_id, title, recipient_count, created_at) VALUES (?, ?, ?, ?, ?)'

export async function addFeedItem(db: D1Database, senderId: string, title: string, recipientCount: number, now: number): Promise<void> {
  await db.prepare(INSERT_FEED_ITEM).bind(crypto.randomUUID(), senderId, title, recipientCount, now).run()
}

/**
 * Writes a sent recipe in one batch (one transaction), so it lands whole or not at all: a recipes row
 * per recipient holding `payload`, the sender's feed item, and a recipe_media row for each copy and file.
 * `id` becomes the feed item's id, so a second batch for the same send fails on it and writes nothing.
 */
export async function sendRecipe(
  db: D1Database,
  send: { id: string; senderId: string; title: string; payload: string; recipientIds: string[]; mediaKeys: string[] },
  now: number,
): Promise<void> {
  // Feed and recipe ids must stay lowercase UUIDs, as crypto.randomUUID() makes them: the feed cursor depends on it.
  const recipeIds = send.recipientIds.map(() => crypto.randomUUID())
  const recipe = db.prepare('INSERT INTO recipes (id, sender_id, recipient_id, title, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
  const link = db.prepare('INSERT INTO recipe_media (recipe_id, media_key) VALUES (?, ?)')
  await db.batch([
    ...recipeIds.map((id, i) => recipe.bind(id, send.senderId, send.recipientIds[i]!, send.title, send.payload, now)),
    db.prepare(INSERT_FEED_ITEM).bind(send.id, send.senderId, send.title, send.recipientIds.length, now),
    ...recipeIds.flatMap((id) => send.mediaKeys.map((key) => link.bind(id, key))),
  ])
}

/** How many recipients the sender's sends after `since` went to. From feed_items, since an opened recipe's row is gone. */
export async function recipientsSentSince(db: D1Database, senderId: string, since: number): Promise<number> {
  const row = await db
    .prepare('SELECT COALESCE(SUM(recipient_count), 0) AS n FROM feed_items WHERE sender_id = ? AND created_at > ?')
    .bind(senderId, since)
    .first<{ n: number }>()
  return row!.n
}

/** Who sent the feed item `id`, or null when there is none. */
export async function findFeedSender(db: D1Database, id: string): Promise<string | null> {
  const row = await db.prepare('SELECT sender_id AS senderId FROM feed_items WHERE id = ?').bind(id).first<{ senderId: string }>()
  return row?.senderId ?? null
}

/** An uploaded step photo or video. `key` is its R2 key. */
export type Media = { key: string; ownerId: string; kind: MediaKind; contentType: string; bytes: number }

export async function addMedia(db: D1Database, media: Media, now: number): Promise<void> {
  await db
    .prepare('INSERT INTO media (key, owner_id, kind, content_type, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(media.key, media.ownerId, media.kind, media.contentType, media.bytes, now)
    .run()
}

/** The bytes of the owner's uploads made after `since`. */
export async function bytesUploadedSince(db: D1Database, ownerId: string, since: number): Promise<number> {
  const row = await db.prepare('SELECT COALESCE(SUM(bytes), 0) AS n FROM media WHERE owner_id = ? AND created_at > ?').bind(ownerId, since).first<{ n: number }>()
  return row!.n
}

/** The owner's media among `keys`, with their kinds. Keys that are not theirs are left out. */
export async function findOwnMedia(db: D1Database, ownerId: string, keys: string[]): Promise<{ key: string; kind: MediaKind }[]> {
  if (keys.length === 0) return []
  const { results } = await db
    .prepare(`SELECT key, kind FROM media WHERE owner_id = ? AND key IN (${keys.map(() => '?').join(', ')})`)
    .bind(ownerId, ...keys)
    .all<{ key: string; kind: MediaKind }>()
  return results
}

/** Deletes the owner's media row while no recipe uses it. One statement, so a send cannot attach the file in between. True when it deleted. */
export async function removeMedia(db: D1Database, ownerId: string, key: string): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM media WHERE key = ? AND owner_id = ? AND NOT EXISTS (SELECT 1 FROM recipe_media WHERE media_key = ?)')
    .bind(key, ownerId, key)
    .run()
  return meta.changes > 0
}

const ITEM = 'SELECT fi.id, fi.sender_id, fi.title, fi.recipient_count, fi.created_at'

/**
 * The viewer's own items, plus each accepted friend's items made at or after the friendship was
 * accepted. Newest first; `before` is the last item already seen. Two branches, so that both reach
 * feed_items through its (sender_id, created_at) index instead of scanning everyone's items.
 */
export async function listFeed(
  db: D1Database,
  viewerId: string,
  { before, limit }: { before?: { createdAt: number; id: string }; limit: number },
): Promise<FeedRow[]> {
  const older = before ? 'WHERE (i.created_at < ?) OR (i.created_at = ? AND i.id < ?)' : ''
  const cursor = before ? [before.createdAt, before.createdAt, before.id] : []
  const { results } = await db
    .prepare(
      `SELECT i.id, i.sender_id AS senderId, u.name, u.face_key AS faceKey, i.title,
         i.recipient_count AS recipientCount, i.created_at AS createdAt
       FROM (
         ${ITEM} FROM feed_items fi WHERE fi.sender_id = ?
         UNION ALL
         ${ITEM} FROM friendships f JOIN feed_items fi
           ON fi.sender_id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END AND fi.created_at >= f.accepted_at
           WHERE (f.user_a = ? OR f.user_b = ?) AND f.status = 'accepted'
       ) i JOIN users u ON u.id = i.sender_id
       ${older}
       ORDER BY i.created_at DESC, i.id DESC LIMIT ?`,
    )
    .bind(viewerId, viewerId, viewerId, viewerId, ...cursor, limit)
    .all<Omit<FeedRow, 'sender'> & { senderId: string; name: string; faceKey: string | null }>()
  return results.map(({ senderId, name, faceKey, ...item }) => ({ ...item, sender: { id: senderId, name, faceKey } }))
}

/** A recipe's sender `u`, and `friend`, 1 when the recipient and they are accepted friends now. */
const SENDER = `r.sender_id AS senderId, u.name, u.face_key AS faceKey,
  EXISTS (SELECT 1 FROM friendships WHERE user_a = min(r.sender_id, r.recipient_id)
    AND user_b = max(r.sender_id, r.recipient_id) AND status = 'accepted') AS friend`
const WITH_SENDER = 'FROM recipes r JOIN users u ON u.id = r.sender_id'

type SenderRow = { senderId: string; name: string; faceKey: string | null; friend: number }
export type Sender = { from: Person; friend: boolean }

const sender = ({ senderId, name, faceKey, friend }: SenderRow): Sender => ({ from: { id: senderId, name, faceKey }, friend: friend === 1 })

/** The most cards the inbox lists. */
const MAX_INBOX = 100

export type InboxRow = Sender & { id: string; title: string; sentAt: number }

/** The recipes sent to `userId` and not yet opened (opening deletes the row), newest first. */
export async function listInbox(db: D1Database, userId: string): Promise<InboxRow[]> {
  const { results } = await db
    .prepare(`SELECT r.id, r.title, r.created_at AS sentAt, ${SENDER} ${WITH_SENDER} WHERE r.recipient_id = ? ORDER BY r.created_at DESC, r.id DESC LIMIT ?`)
    .bind(userId, MAX_INBOX)
    .all<SenderRow & { id: string; title: string; sentAt: number }>()
  return results.map(({ id, title, sentAt, ...row }) => ({ id, title, sentAt, ...sender(row) }))
}

/** How long a media grant works. */
const GRANT_MS = 30 * 60_000

/** `tokens` holds a grant token for each of the recipe's files, by R2 key. */
export type OpenedRecipe = Sender & { title: string; payload: string; tokens: Map<string, string> }

/**
 * Opens `recipientId`'s recipe `id`, once: it is deleted and each of its files gets a grant. Null when
 * there is no such recipe for them. The reads come first, since a sent recipe never changes. The writes
 * are one batch (one transaction), so a failure keeps the recipe, and each acts only while the row is
 * still there, so of two opens at the same moment one gets it. The delete is last: the others need the row.
 */
export async function openRecipe(
  db: D1Database,
  { id, recipientId, now }: { id: string; recipientId: string; now: number },
): Promise<OpenedRecipe | null> {
  const { results } = await db
    .prepare(`SELECT rm.media_key AS mediaKey, ${SENDER} ${WITH_SENDER} LEFT JOIN recipe_media rm ON rm.recipe_id = r.id WHERE r.id = ? AND r.recipient_id = ?`)
    .bind(id, recipientId)
    .all<SenderRow & { mediaKey: string | null }>()
  const [first] = results
  if (!first) return null

  const tokens = new Map(results.flatMap(({ mediaKey }) => (mediaKey ? [[mediaKey, randomToken()] as const] : [])))
  const grant = db.prepare(
    `INSERT INTO media_grants (token_hash, media_key, viewer_id, expires_at)
     SELECT ?, rm.media_key, r.recipient_id, ? FROM recipe_media rm JOIN recipes r ON r.id = rm.recipe_id
     WHERE r.id = ? AND r.recipient_id = ? AND rm.media_key = ?`,
  )
  const grants = await Promise.all([...tokens].map(async ([key, token]) => grant.bind(await sha256(token), now + GRANT_MS, id, recipientId, key)))
  const written = await db.batch<{ title: string; payload: string }>([
    db
      .prepare(
        `UPDATE media SET last_opened_at = ? WHERE key IN
         (SELECT rm.media_key FROM recipe_media rm JOIN recipes r ON r.id = rm.recipe_id WHERE r.id = ? AND r.recipient_id = ?)`,
      )
      .bind(now, id, recipientId),
    ...grants,
    db.prepare('DELETE FROM recipes WHERE id = ? AND recipient_id = ? RETURNING title, payload').bind(id, recipientId),
  ])
  const deleted = written.at(-1)?.results[0]
  return deleted ? { ...sender(first), ...deleted, tokens } : null
}

/** The file `token` lets `viewerId` load, while the grant lasts. A grant is not used up: a video asks for many ranges. */
export async function findGrant(
  db: D1Database,
  token: string,
  viewerId: string,
  now: number,
): Promise<{ mediaKey: string; contentType: string; bytes: number } | null> {
  return db
    .prepare(
      `SELECT m.key AS mediaKey, m.content_type AS contentType, m.bytes FROM media_grants g JOIN media m ON m.key = g.media_key
       WHERE g.token_hash = ? AND g.viewer_id = ? AND g.expires_at > ?`,
    )
    .bind(await sha256(token), viewerId, now)
    .first<{ mediaKey: string; contentType: string; bytes: number }>()
}

export async function countAiUses(db: D1Database, userId: string, day: string): Promise<number> {
  const row = await db.prepare('SELECT count FROM ai_uses WHERE user_id = ? AND day = ?').bind(userId, day).first<{ count: number }>()
  return row?.count ?? 0
}

/** False, and nothing written, when the person has `limit` uses on `day`. One statement, so parallel calls cannot pass the limit. */
export async function takeAiUse(db: D1Database, userId: string, day: string, limit: number): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT INTO ai_uses (user_id, day, count) SELECT ?, ?, 1 WHERE ? > 0
       ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1 WHERE count < ?`,
    )
    .bind(userId, day, limit, limit)
    .run()
  return meta.changes > 0
}

/** Gives back a use taken on `day`, never going below 0. */
export async function giveBackAiUse(db: D1Database, userId: string, day: string): Promise<void> {
  await db.prepare('UPDATE ai_uses SET count = count - 1 WHERE user_id = ? AND day = ? AND count > 0').bind(userId, day).run()
}
