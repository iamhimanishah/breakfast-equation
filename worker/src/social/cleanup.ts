/**
 * The daily cleanup: expired recipes, and files, grants, sessions and AI-use rows that are spent. Then
 * objects with no row, a stretch of the bucket at a time, going on from where the last run stopped.
 */

import type { Env } from '../env.ts'

export type CleanupCounts = {
  recipes: number
  media: number
  grants: number
  sessions: number
  aiUses: number
  orphans: number
  /** The steps that threw. A later run does what they left. */
  failed: string[]
}

type Step = Exclude<keyof CleanupCounts, 'failed'>

const DAY_MS = 24 * 60 * 60 * 1000
const RECIPE_MS = 30 * DAY_MS
/** Each step works in passes of at most this many rows or objects, and at most MAX_PASSES of them. */
const PASS = 100
const MAX_PASSES = 50
/** The cleanup_state row that holds the last key the orphan scan listed. */
const ORPHANS_AFTER = 'orphans_after'

/** Runs `pass` until it says nothing is left, or MAX_PASSES times. */
async function passes(pass: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < MAX_PASSES && (await pass()); i++);
}

/**
 * Deletes the rows of `table` that match `where`, PASS at a time. Each pass is one statement, so a row that
 * stops matching (a send links a file) is never deleted on an old read. `gone` gets what a pass removed.
 */
async function deleteRows<T>(env: Env, table: string, where: string, value: number | string, returning: string, gone: (rows: T[]) => unknown) {
  const statement = env.DB.prepare(
    `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${where} LIMIT ${PASS}) RETURNING ${returning}`,
  ).bind(value)
  await passes(async () => {
    const { results } = await statement.all<T>()
    if (results.length) await gone(results)
    return results.length === PASS
  })
}

/**
 * Deletes objects under media/ that are over a day old and have no row: what a failed upload or delete left.
 * A run that stops before the end of the listing saves its place, and one that reaches the end forgets it.
 */
async function deleteOrphans(env: Env, now: number, removed: (n: number) => void) {
  const saved = await env.DB.prepare('SELECT value FROM cleanup_state WHERE name = ?').bind(ORPHANS_AFTER).first<{ value: string }>()
  let cursor: string | undefined
  let last: string | undefined
  await passes(async () => {
    // Only media/: faces share the bucket and have no media rows. The cursor takes over after the first page.
    const page = await env.MEDIA.list({ prefix: 'media/', limit: PASS, ...(cursor ? { cursor } : { startAfter: saved?.value }) })
    last = page.objects.at(-1)?.key ?? last
    const old = page.objects.filter((o) => o.uploaded.getTime() < now - DAY_MS).map((o) => o.key)
    if (old.length) {
      const { results } = await env.DB.prepare('SELECT key FROM media WHERE key IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(old))
        .all<{ key: string }>()
      const known = new Set(results.map((r) => r.key))
      const orphans = old.filter((key) => !known.has(key))
      if (orphans.length) {
        await env.MEDIA.delete(orphans)
        removed(orphans.length)
      }
    }
    // R2 may return a short page with more to come, so only `truncated` says when to stop.
    cursor = page.truncated ? page.cursor : undefined
    return page.truncated
  })
  // A cursor left over means the run stopped at its cap with more to list.
  if (cursor === undefined) {
    await env.DB.prepare('DELETE FROM cleanup_state WHERE name = ?').bind(ORPHANS_AFTER).run()
  } else if (last !== undefined) {
    await env.DB.prepare('INSERT INTO cleanup_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value')
      .bind(ORPHANS_AFTER, last)
      .run()
  }
}

/**
 * Runs every step, even after one fails, and logs one line of counts. Never rejects. Errors are dropped
 * unread: a D1 or R2 message may hold a key.
 */
export async function cleanUp(env: Env, now: number): Promise<CleanupCounts> {
  const started = Date.now()
  const counts: CleanupCounts = { recipes: 0, media: 0, grants: 0, sessions: 0, aiUses: 0, orphans: 0, failed: [] }
  const add = (step: Step) => (rows: unknown[]) => (counts[step] += rows.length)

  // In this order: an expired recipe's files lose their links before the file step looks.
  const steps: [Step, () => Promise<void>][] = [
    ['recipes', () => deleteRows(env, 'recipes', 'created_at < ?', now - RECIPE_MS, '1', add('recipes'))],
    [
      'media',
      // The clock starts at the last opening, so a file someone is watching stays.
      () =>
        deleteRows<{ key: string }>(
          env,
          'media',
          'COALESCE(last_opened_at, created_at) < ? AND NOT EXISTS (SELECT 1 FROM recipe_media WHERE media_key = media.key)',
          now - DAY_MS,
          'key',
          async (rows) => {
            // Rows first: an object left behind by a failed delete is an orphan, which the last step removes.
            counts.media += rows.length
            await env.MEDIA.delete(rows.map((r) => r.key))
          },
        ),
    ],
    ['grants', () => deleteRows(env, 'media_grants', 'expires_at <= ?', now, '1', add('grants'))],
    ['sessions', () => deleteRows(env, 'sessions', 'expires_at <= ?', now, '1', add('sessions'))],
    ['aiUses', () => deleteRows(env, 'ai_uses', 'day < ?', new Date(now).toISOString().slice(0, 10), '1', add('aiUses'))],
    ['orphans', () => deleteOrphans(env, now, (n) => (counts.orphans += n))],
  ]
  for (const [step, run] of steps) {
    try {
      await run()
    } catch {
      counts.failed.push(step)
    }
  }

  const { failed, ...removed } = counts
  console.log(JSON.stringify({ cron: 'cleanup', ...removed, ms: Date.now() - started, ...(failed.length ? { failed } : {}) }))
  return counts
}
