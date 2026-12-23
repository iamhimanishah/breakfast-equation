import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifyGoogleIdToken } from '../src/social/google.ts'
import { b64url, googleSigner } from './google-token.ts'

const CLIENT_ID = 'client-123.apps.googleusercontent.com'
const NOW = 1_800_000_000_000
const NOW_S = NOW / 1000

let keys: JsonWebKey[]
/** Signs whatever it is given, so a rejection comes from the check under test and not from a bad signature. */
let signRaw: (header: string, payload: string) => Promise<string>

beforeAll(async () => {
  ;({ keys, signRaw } = await googleSigner())
})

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

  it('does not fetch keys for a token whose header is refused', async () => {
    const getKeys = vi.fn(async (): Promise<JsonWebKey[]> => {
      throw new Error('should not be called')
    })
    const claims = JSON.stringify(CLAIMS)
    for (const header of [JSON.stringify({ ...HEADER, alg: 'HS256' }), JSON.stringify({ ...HEADER, kid: undefined }), 'not json']) {
      expect(await verifyGoogleIdToken(await signRaw(header, claims), CLIENT_ID, NOW, getKeys)).toBeNull()
    }
    expect(getKeys).not.toHaveBeenCalled()
  })

  it('still throws when keys cannot be fetched for an acceptable header', async () => {
    const getKeys = async (): Promise<JsonWebKey[]> => {
      throw new Error('certs down')
    }
    await expect(verifyGoogleIdToken(await sign(), CLIENT_ID, NOW, getKeys)).rejects.toThrow('certs down')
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

  it('throws on a reply with no keys array and does not cache it', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{}', { headers: { 'cache-control': 'max-age=100' } }))
      .mockResolvedValueOnce(reply('good'))
    await expect(googleKeys()).rejects.toThrow('no keys')
    expect(await googleKeys()).toEqual([{ kid: 'good' }])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps keys for at least 60 s when the reply has no max-age', async () => {
    fetchMock.mockResolvedValueOnce(reply('k', { headers: {} })).mockResolvedValueOnce(reply('later', { headers: {} }))
    expect(await googleKeys()).toEqual([{ kid: 'k' }])
    vi.advanceTimersByTime(59_000)
    expect(await googleKeys()).toEqual([{ kid: 'k' }])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1_000)
    expect(await googleKeys()).toEqual([{ kid: 'later' }])
  })

  it('throws on a failed fetch and does not cache it', async () => {
    fetchMock.mockResolvedValueOnce(reply('bad', { status: 503 })).mockResolvedValueOnce(reply('good'))
    await expect(googleKeys()).rejects.toThrow('503')
    expect(await googleKeys()).toEqual([{ kid: 'good' }])
  })
})
