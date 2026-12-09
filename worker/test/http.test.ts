import { describe, expect, it } from 'vitest'
import worker from '../src/index.ts'
import { PAGES, post, testEnv } from './helpers.ts'
import { corsHeaders, readRequest } from '../src/http.ts'

describe('corsHeaders', () => {
  it('allows a listed origin and varies on Origin', () => {
    expect(corsHeaders(PAGES, PAGES)).toMatchObject({ 'Access-Control-Allow-Origin': PAGES, Vary: 'Origin' })
  })

  it('allows any origin from a comma-separated list', () => {
    expect(corsHeaders('http://localhost:5173', `${PAGES}, http://localhost:5173`)).toMatchObject({
      'Access-Control-Allow-Origin': 'http://localhost:5173',
    })
  })

  it('refuses an unlisted origin and a missing one', () => {
    expect(corsHeaders('https://evil.example', PAGES)).toBeNull()
    expect(corsHeaders(null, PAGES)).toBeNull()
  })
})

describe('readRequest', () => {
  it('reads a parse request', async () => {
    expect(await readRequest(post('/parse', { line: 'juice of half a lemon' }))).toEqual({
      endpoint: 'parse',
      line: 'juice of half a lemon',
    })
  })

  it('reads a branded request', async () => {
    expect(await readRequest(post('/branded', { mode: 'search', query: 'chobani vanilla greek' }))).toEqual({
      endpoint: 'branded',
      mode: 'search',
      query: 'chobani vanilla greek',
    })
  })

  it.each([
    ['a 201-character line', { line: 'a'.repeat(201) }],
    ['an empty line', { line: '   ' }],
    ['a line that is not a string', { line: 42 }],
  ])('rejects %s with 400', async (_, body) => {
    expect(await readRequest(post('/parse', body))).toMatchObject({ status: 400, error: expect.any(String) })
  })

  it('rejects a body that is not JSON with 400', async () => {
    expect(await readRequest(post('/parse', 'not json'))).toMatchObject({ status: 400 })
  })

  it('rejects an unknown mode and a 101-character query with 400', async () => {
    expect(await readRequest(post('/branded', { mode: 'other', query: 'oat milk' }))).toMatchObject({ status: 400 })
    expect(await readRequest(post('/branded', { mode: 'search', query: 'q'.repeat(101) }))).toMatchObject({ status: 400 })
  })

  it('answers GET with 405 and an unknown path with 404', async () => {
    expect(await readRequest(new Request('https://worker.example/parse'))).toMatchObject({ status: 405 })
    expect(await readRequest(post('/nope', {}))).toMatchObject({ status: 404 })
  })
})

describe('router', () => {
  it('refuses a POST with no Origin with 403 before touching any binding', async () => {
    const res = await worker.fetch(post('/parse', { line: 'oats' }, null), testEnv())
    expect(res.status).toBe(403)
  })

  it('answers a preflight from an allowed origin', async () => {
    const res = await worker.fetch(new Request('https://worker.example/parse', { method: 'OPTIONS', headers: { Origin: PAGES } }), testEnv())
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST')
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
  })

  it('returns a bad request as JSON with CORS headers', async () => {
    const res = await worker.fetch(post('/parse', { line: '' }), testEnv())
    expect(res.status).toBe(400)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(await res.json()).toMatchObject({ error: 'bad_request', message: expect.any(String) })
  })
})
