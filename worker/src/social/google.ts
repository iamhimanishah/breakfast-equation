const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com']
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
const CLOCK_SKEW_MS = 60_000
const MIN_CACHE_S = 60

function decodeBase64Url(part: string): Uint8Array<ArrayBuffer> {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
  return Uint8Array.from(binary, (c) => c.charCodeAt(0))
}

function decodeJson(part: string): Record<string, unknown> {
  const value: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(part)))
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

/**
 * The claims of a Google ID token, or null when the token is not one we accept. `now` is in milliseconds.
 * A failure to get Google's keys is not the token's fault, so it throws instead.
 */
export async function verifyGoogleIdToken(
  token: string,
  clientId: string,
  now: number,
  getKeys: () => Promise<JsonWebKey[]>,
): Promise<{ sub: string; email: string; name: string } | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  // Check the header before fetching keys, so a junk token never makes the Worker call Google.
  let kid: string
  try {
    const header = decodeJson(parts[0])
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null
    kid = header.kid
  } catch {
    return null
  }
  const keys = await getKeys()
  try {
    const jwk = keys.find((k) => (k as { kid?: string }).kid === kid)
    if (!jwk) return null
    const key = await crypto.subtle.importKey('jwk', jwk, RS256, false, ['verify'])
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    if (!(await crypto.subtle.verify(RS256.name, key, decodeBase64Url(parts[2]), signed))) return null

    const { iss, aud, exp, iat, sub, email, email_verified, name } = decodeJson(parts[1])
    if (typeof iss !== 'string' || !ISSUERS.includes(iss) || aud !== clientId) return null
    if (typeof exp !== 'number' || exp * 1000 <= now) return null
    if (typeof iat !== 'number' || iat * 1000 > now + CLOCK_SKEW_MS) return null
    if (email_verified !== true || typeof sub !== 'string' || !sub || typeof email !== 'string' || !email) return null
    return { sub, email, name: typeof name === 'string' && name ? name : email.split('@')[0] }
  } catch {
    return null
  }
}

let cached: { keys: JsonWebKey[]; expiresAt: number } | undefined

/** Google's public signing keys, kept in memory for the response's max-age, and at least 60 s. */
export async function googleKeys(): Promise<JsonWebKey[]> {
  if (cached && Date.now() < cached.expiresAt) return cached.keys
  const res = await fetch(CERTS_URL)
  if (!res.ok) throw new Error(`Google certs request failed: ${res.status}`)
  const { keys } = (await res.json()) as { keys?: unknown }
  if (!Array.isArray(keys)) throw new Error('Google certs response has no keys')
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 0)
  cached = { keys: keys as JsonWebKey[], expiresAt: Date.now() + Math.max(MIN_CACHE_S, maxAge) * 1000 }
  return cached.keys
}
