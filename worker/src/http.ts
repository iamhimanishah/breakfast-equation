export const MAX_LINE = 200
export const MAX_QUERY = 100

export type WorkerRequest =
  | { endpoint: 'parse'; line: string }
  | { endpoint: 'branded'; mode: 'search' | 'estimate'; query: string }

export type RequestError = { error: string; status: 400 | 404 | 405 }

/** CORS headers for a listed origin, or null when the origin is missing or not listed. */
export function corsHeaders(origin: string | null, allowed: string): Record<string, string> | null {
  if (!origin) return null
  const list = allowed.split(',').map((o) => o.trim())
  if (!list.includes(origin)) return null
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
}

export function json(status: number, body: unknown, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...Object.fromEntries(new Headers(headers)), 'Content-Type': 'application/json' },
  })
}

function text(value: unknown, max: number, name: string): string | RequestError {
  if (typeof value !== 'string' || value.trim() === '') return { status: 400, error: `Send a ${name} as text.` }
  if (value.length > max) return { status: 400, error: `The ${name} is longer than ${max} characters.` }
  return value
}

/** Checks the method, path and body, and returns the request or a plain error. */
export async function readRequest(req: Request): Promise<WorkerRequest | RequestError> {
  const path = new URL(req.url).pathname
  if (path !== '/parse' && path !== '/branded') return { status: 404, error: 'Not found.' }
  if (req.method !== 'POST') return { status: 405, error: 'Use POST.' }
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return { status: 400, error: 'Send a JSON body.' }
  }
  if (typeof body !== 'object' || body === null) return { status: 400, error: 'Send a JSON object.' }
  const fields = body as Record<string, unknown>
  if (path === '/parse') {
    const line = text(fields.line, MAX_LINE, 'line')
    return typeof line === 'string' ? { endpoint: 'parse', line } : line
  }
  if (fields.mode !== 'search' && fields.mode !== 'estimate') return { status: 400, error: 'Mode must be "search" or "estimate".' }
  const query = text(fields.query, MAX_QUERY, 'query')
  return typeof query === 'string' ? { endpoint: 'branded', mode: fields.mode, query } : query
}
