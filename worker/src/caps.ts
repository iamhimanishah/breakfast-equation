import type { Env } from './env.ts'
import { json } from './http.ts'

export type Kind = 'ai' | 'usda'
export type TakeResult = { ok: true } | { ok: false; until: string }

export const PAUSED_AI = 'AI help is paused until tomorrow. You can still pick a food or enter values by hand.'
export const PAUSED_USDA = 'Brand search is paused for the rest of this hour. You can still pick a food or enter values by hand.'
export const BUSY = 'Too many requests. Try again in a minute.'

/** AI calls count per UTC day, USDA calls per UTC hour. Returns the bucket key and when the next one starts. */
function bucket(kind: Kind, now: Date): { key: string; next: Date } {
  if (kind === 'ai') {
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
    return { key: `ai:${now.toISOString().slice(0, 10)}`, next }
  }
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours() + 1))
  return { key: `usda:${now.toISOString().slice(0, 13)}`, next }
}

/** Takes one slot from the current bucket if any are left, and drops this kind's older buckets. */
export function takeSlot(counts: Map<string, number>, kind: Kind, now: Date, caps: { ai: number; usda: number }): TakeResult {
  const { key, next } = bucket(kind, now)
  for (const k of [...counts.keys()]) if (k.startsWith(`${kind}:`) && k !== key) counts.delete(k)
  const used = counts.get(key) ?? 0
  if (used >= caps[kind]) return { ok: false, until: next.toISOString() }
  counts.set(key, used + 1)
  return { ok: true }
}

function capsFrom(env: Env): { ai: number; usda: number } {
  const n = (v: string, fallback: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback)
  return { ai: n(env.DAILY_AI_CAP, 300), usda: n(env.HOURLY_USDA_CAP, 800) }
}

/** One site-wide counter (SQLite-backed Durable Object), reached by name "site". */
export class Caps {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {}

  async fetch(req: Request): Promise<Response> {
    const { kind } = (await req.json()) as { kind: Kind }
    const stored = (await this.state.storage.get<Record<string, number>>('counts')) ?? {}
    const counts = new Map(Object.entries(stored))
    const result = takeSlot(counts, kind, new Date(), capsFrom(this.env))
    await this.state.storage.put('counts', Object.fromEntries(counts))
    return Response.json(result)
  }
}

/** The visitor's limit, then the site's cap. A 429 response to send back, or null to go on. */
export async function limit(env: Env, kind: Kind, ip: string, cors: Record<string, string>): Promise<Response | null> {
  const limiter = kind === 'ai' ? env.AI_LIMITER : env.USDA_LIMITER
  const { success } = await limiter.limit({ key: ip })
  if (!success) return json(429, { error: 'busy', message: BUSY }, cors)
  const stub = env.CAPS.get(env.CAPS.idFromName('site'))
  const res = await stub.fetch('https://caps/take', { method: 'POST', body: JSON.stringify({ kind }) })
  const take = (await res.json()) as TakeResult
  if (take.ok) return null
  return json(429, { error: 'paused', message: kind === 'ai' ? PAUSED_AI : PAUSED_USDA, until: take.until }, cors)
}
