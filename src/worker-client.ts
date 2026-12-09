import type { BrandedReply, EstimateReply, ParseReply, WorkerErrorBody } from './engine/worker-types.ts'

const TIMEOUT_MS = 12_000
export const NOT_AVAILABLE = {
  ai: "AI help isn't available right now. You can still pick a food or enter values by hand.",
  brands: "Brand search isn't available right now. You can still pick a food or enter values by hand.",
}

/** An error whose message is the plain sentence to show the person. */
export class WorkerError extends Error {}

/** The Worker's address from the build, or undefined when the site was built without one (no Worker buttons). */
export function workerUrl(): string | undefined {
  const url = (import.meta.env.VITE_WORKER_URL ?? '').trim().replace(/\/+$/, '')
  return url || undefined
}

async function call<T>(path: string, body: unknown, fallback: string): Promise<T> {
  const base = workerUrl()
  if (!base) throw new WorkerError(fallback)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
  } catch {
    throw new WorkerError(fallback)
  } finally {
    clearTimeout(timer)
  }
  let data: unknown
  try {
    data = await res.json()
  } catch {
    throw new WorkerError(fallback)
  }
  if (res.ok) return data as T
  const message = (data as Partial<WorkerErrorBody> | null)?.message
  throw new WorkerError(typeof message === 'string' && message ? message : fallback)
}

export function askAI(line: string): Promise<ParseReply> {
  return call('/parse', { line }, NOT_AVAILABLE.ai)
}

export function searchBrands(query: string): Promise<BrandedReply> {
  return call('/branded', { mode: 'search', query }, NOT_AVAILABLE.brands)
}

export function estimateBrand(query: string): Promise<EstimateReply> {
  return call('/branded', { mode: 'estimate', query }, NOT_AVAILABLE.ai)
}
