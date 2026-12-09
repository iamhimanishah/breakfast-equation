import type { Env } from './env.ts'
export { Caps } from './caps.ts'
export { ReplyCache } from './cache.ts'
import { corsHeaders, json, readRequest } from './http.ts'

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(req.headers.get('Origin'), env.ALLOWED_ORIGINS)
    // No allowed Origin: refuse before any limit or upstream call.
    if (!cors) return json(403, { error: 'forbidden', message: 'This origin may not call the Worker.' })
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
      })
    }
    const request = await readRequest(req)
    if ('error' in request) return json(request.status, { error: 'bad_request', message: request.error }, cors)
    return json(501, { error: 'upstream', message: 'Not built yet.' }, cors)
  },
}
