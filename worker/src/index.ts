import type { EstimateReply, WorkerErrorBody } from '../../src/engine/worker-types.ts'
import { cacheKey, cached } from './cache.ts'
import { siteCap, visitorLimit } from './caps.ts'
import type { Env } from './env.ts'
import { LimitedError, UnreadableError } from './errors.ts'
import { corsHeaders, json, readRequest, type WorkerRequest } from './http.ts'
import { NOT_AVAILABLE, UNREADABLE } from './messages.ts'
import { handleParse, keepInCache } from './parse.ts'
import { searchBranded } from './usda.ts'
import { handleApi } from './social/api.ts'
import { cleanUp } from './social/cleanup.ts'
import { estimateFood } from './estimate.ts'

export { Caps } from './caps.ts'
export { ReplyCache } from './cache.ts'

/**
 * Runs one endpoint after the visitor limit: cache get, then the site cap (inside make, so a
 * refusal caches nothing), then the upstream call, then cache put.
 */
async function serve(request: WorkerRequest, env: Env, cors: Record<string, string>): Promise<{ body: unknown; hit: boolean }> {
  const key =
    request.endpoint === 'parse' ? await cacheKey('parse', '', request.line) : await cacheKey('branded', request.mode, request.query)
  const kind = kindOf(request)
  return cached(
    env,
    key,
    async () => {
      const capped = await siteCap(env, kind, cors)
      if (capped) throw new LimitedError(capped)
      if (request.endpoint === 'parse') return handleParse(request.line, env)
      if (request.mode === 'search') return searchBranded(request.query, env)
      return estimateFood(request.query, env)
    },
    // A parse reply that copies the line is served but not kept (see keepInCache).
    (body) => request.endpoint !== 'parse' || keepInCache(request.line, body),
  )
}

/** AI calls (parse, estimate) count against the AI limits; brand searches against the USDA ones. */
function kindOf(request: WorkerRequest): 'ai' | 'usda' {
  return request.endpoint === 'parse' || request.mode === 'estimate' ? 'ai' : 'usda'
}

/** An estimate is cached without a name; the visitor gets their own wording back. */
function withName(request: WorkerRequest, body: unknown): unknown {
  if (request.endpoint !== 'branded' || request.mode !== 'estimate') return body
  const reply = body as EstimateReply
  return { ...reply, food: { ...reply.food, name: request.query.trim() } }
}

function failure(e: unknown, kind: 'ai' | 'usda', cors: Record<string, string>): Response {
  if (e instanceof LimitedError) return e.response
  const body: WorkerErrorBody =
    e instanceof UnreadableError ? { error: 'unreadable', message: UNREADABLE } : { error: 'upstream', message: NOT_AVAILABLE[kind] }
  return json(502, body, cors)
}

export default {
  /** The daily cron (see wrangler.jsonc). */
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(cleanUp(env, Date.now()))
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    // The social app's routes have their own origin rules and credentialed CORS.
    if (new URL(req.url).pathname.startsWith('/api/')) return handleApi(req, env)
    const started = Date.now()
    const cors = corsHeaders(req.headers.get('Origin'), env.ALLOWED_ORIGINS)
    // No allowed Origin: refuse before any limit or upstream call.
    if (!cors) return json(403, { error: 'forbidden', message: 'This origin may not call the Worker.' } satisfies WorkerErrorBody)
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
      })
    }
    const request = await readRequest(req)
    if ('error' in request) return json(request.status, { error: 'bad_request', message: request.error } satisfies WorkerErrorBody, cors)
    const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown'
    const busy = await visitorLimit(env, kindOf(request), ip, cors)
    if (busy) return busy
    let res: Response
    let cache = 'MISS'
    let why: string | undefined
    try {
      const { body, hit } = await serve(request, env, cors)
      cache = hit ? 'HIT' : 'MISS'
      // The cache result goes to the logs only: a response header would let anyone test whether another visitor sent a line.
      res = json(200, withName(request, body), cors)
    } catch (e) {
      res = failure(e, kindOf(request), cors)
      // The error's class and message hold HTTP statuses and fixed phrases only, never the line or query.
      if (!(e instanceof LimitedError)) why = e instanceof Error ? `${e.name}: ${e.message}` : 'unknown error'
    }
    // Endpoint, status, timing and why it failed: never the line or query.
    console.log(JSON.stringify({ endpoint: request.endpoint, status: res.status, cache, ms: Date.now() - started, ...(why ? { why } : {}) }))
    return res
  },
}
