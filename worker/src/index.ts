import type { WorkerErrorBody } from '../../src/engine/worker-types.ts'
import { cacheKey, cached } from './cache.ts'
import { siteCap, visitorLimit } from './caps.ts'
import type { Env } from './env.ts'
import { LimitedError, UnreadableError } from './errors.ts'
import { corsHeaders, json, readRequest, type WorkerRequest } from './http.ts'
import { handleParse } from './parse.ts'
import { searchBranded } from './usda.ts'
import { estimateFood } from './estimate.ts'
import type { EstimateReply } from '../../src/engine/worker-types.ts'

export { Caps } from './caps.ts'
export { ReplyCache } from './cache.ts'

const NOT_AVAILABLE = {
  ai: "AI help isn't available right now. You can still pick a food or enter values by hand.",
  usda: "Brand search isn't available right now. You can still pick a food or enter values by hand.",
}
const UNREADABLE = "The AI's answer didn't make sense. You can still pick a food or enter values by hand."

/**
 * Runs one endpoint after the visitor limit: cache get, then the site cap (inside make, so a
 * refusal caches nothing), then the upstream call, then cache put.
 */
async function serve(request: WorkerRequest, env: Env, cors: Record<string, string>): Promise<{ body: unknown; hit: boolean }> {
  const key =
    request.endpoint === 'parse' ? await cacheKey('parse', '', request.line) : await cacheKey('branded', request.mode, request.query)
  const kind = kindOf(request)
  return cached(env, key, async () => {
    const capped = await siteCap(env, kind, cors)
    if (capped) throw new LimitedError(capped)
    if (request.endpoint === 'parse') return handleParse(request.line, env)
    if (request.mode === 'search') return searchBranded(request.query, env)
    return estimateFood(request.query, env)
  })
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
  async fetch(req: Request, env: Env): Promise<Response> {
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
    try {
      const { body, hit } = await serve(request, env, cors)
      cache = hit ? 'HIT' : 'MISS'
      res = json(200, withName(request, body), { ...cors, 'X-Cache': cache })
    } catch (e) {
      res = failure(e, kindOf(request), cors)
    }
    // Endpoint, status and timing only: never the line or query.
    console.log(JSON.stringify({ endpoint: request.endpoint, status: res.status, cache, ms: Date.now() - started }))
    return res
  },
}
