import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifyGoogleIdToken } from '../src/social/google.ts'

const CLIENT_ID = 'client-123.apps.googleusercontent.com'
const NOW = 1_800_000_000_000
const NOW_S = NOW / 1000
const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }

let privateKey: CryptoKey
let keys: JsonWebKey[]

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(RSA, true, ['sign', 'verify'])) as CryptoKeyPair
  privateKey = pair.privateKey
  keys = [{ ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey), kid: 'key-1' } as JsonWebKey]
})

const b64url = (bytes: string | ArrayBuffer) => Buffer.from(bytes as ArrayBuffer).toString('base64url')

const HEADER = { alg: 'RS256', kid: 'key-1', typ: 'JWT' }
const CLAIMS = {
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  sub: '1234567890',
  email: 'maya@example.com',
  email_verified: true,
  name: 'Maya',
  iat: NOW_S - 10,
  exp: NOW_S + 3600,
}

/** Signs whatever it is given, so a rejection comes from the check under test and not from a bad signature. */
async function signRaw(header: string, payload: string): Promise<string> {
  const data = `${b64url(header)}.${b64url(payload)}`
  const signature = await crypto.subtle.sign(RSA.name, privateKey, new TextEncoder().encode(data))
  return `${data}.${b64url(signature)}`
}

const sign = (claims: object = {}, header: object = {}) =>
  signRaw(JSON.stringify({ ...HEADER, ...header }), JSON.stringify({ ...CLAIMS, ...claims }))

const verify = (token: string) => verifyGoogleIdToken(token, CLIENT_ID, NOW, async () => keys)

describe('verifyGoogleIdToken', () => {
  it('accepts a correctly signed token', async () => {
    expect(await verify(await sign())).toEqual({ sub: '1234567890', email: 'maya@example.com', name: 'Maya' })
  })

  it('accepts the issuer without a scheme and an iat up to 60 s ahead', async () => {
    expect(await verify(await sign({ iss: 'accounts.google.com', iat: NOW_S + 60 }))).not.toBeNull()
  })

  it('falls back to the start of the email for a missing name', async () => {
    expect(await verify(await sign({ name: undefined }))).toMatchObject({ name: 'maya' })
  })

  it.each<[string, object, object?]>([
    ['expired', { exp: NOW_S - 1 }],
    ['expiring right now', { exp: NOW_S }],
    ['no exp', { exp: undefined }],
    ['issued more than 60 s ahead', { iat: NOW_S + 61 }],
    ['no iat', { iat: undefined }],
    ['wrong aud', { aud: 'someone-else' }],
    ['aud as an array', { aud: [CLIENT_ID] }],
    ['wrong iss', { iss: 'https://accounts.google.com.evil.example' }],
    ['email_verified false', { email_verified: false }],
    ['email_verified as a string', { email_verified: 'true' }],
    ['no sub', { sub: undefined }],
    ['no email', { email: undefined }],
    ['alg none', {}, { alg: 'none' }],
    ['alg HS256', {}, { alg: 'HS256' }],
    ['unknown kid', {}, { kid: 'key-2' }],
    ['no kid', {}, { kid: undefined }],
  ])('refuses: %s', async (_name, claims, header) => {
    expect(await verify(await sign(claims, header))).toBeNull()
  })

  it('refuses an unsigned alg none token', async () => {
    const [, payload] = (await sign()).split('.')
    expect(await verify(`${b64url(JSON.stringify({ ...HEADER, alg: 'none' }))}.${payload}.`)).toBeNull()
  })

  it('refuses a tampered payload', async () => {
    const [header, , signature] = (await sign()).split('.')
    const forged = b64url(JSON.stringify({ ...CLAIMS, email: 'attacker@example.com' }))
    expect(await verify(`${header}.${forged}.${signature}`)).toBeNull()
  })

  it.each(['', 'abc', 'a.b', 'a.b.c.d', '..', '!!!.???.***'])('refuses malformed input %j', async (token) => {
    expect(await verify(token)).toBeNull()
  })

  it('refuses a header or payload that is not a JSON object', async () => {
    const header = JSON.stringify(HEADER)
    const claims = JSON.stringify(CLAIMS)
    for (const bad of ['not json', 'null', '7']) {
      expect(await verify(await signRaw(bad, claims))).toBeNull()
      expect(await verify(await signRaw(header, bad))).toBeNull()
    }
  })

  it('refuses a key that cannot be imported', async () => {
    const broken = [{ kty: 'RSA', kid: 'key-1' } as JsonWebKey]
    expect(await verifyGoogleIdToken(await sign(), CLIENT_ID, NOW, async () => broken)).toBeNull()
  })
})

describe('googleKeys', () => {
  const reply = (kid: string, init: ResponseInit = {}) =>
    new Response(JSON.stringify({ keys: [{ kid }] }), { headers: { 'cache-control': 'public, max-age=100, must-revalidate' }, ...init })
  let fetchMock: ReturnType<typeof vi.fn>
  let googleKeys: () => Promise<JsonWebKey[]>

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    ;({ googleKeys } = await import('../src/social/google.ts'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps the keys for max-age, then fetches them again', async () => {
    fetchMock.mockResolvedValueOnce(reply('old')).mockResolvedValueOnce(reply('new'))
    expect(await googleKeys()).toEqual([{ kid: 'old' }])
    vi.advanceTimersByTime(99_000)
    expect(await googleKeys()).toEqual([{ kid: 'old' }])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('https://www.googleapis.com/oauth2/v3/certs')
    vi.advanceTimersByTime(1_000)
    expect(await googleKeys()).toEqual([{ kid: 'new' }])
  })

  it('throws on a failed fetch and does not cache it', async () => {
    fetchMock.mockResolvedValueOnce(reply('bad', { status: 503 })).mockResolvedValueOnce(reply('good'))
    await expect(googleKeys()).rejects.toThrow('503')
    expect(await googleKeys()).toEqual([{ kid: 'good' }])
  })
})
