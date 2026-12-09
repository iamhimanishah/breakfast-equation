import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkerError, askAI, estimateBrand, searchBrands, workerUrl } from './worker-client.ts'

const NOT_AVAILABLE = "AI help isn't available right now. You can still pick a food or enter values by hand."
const LEMON = { amount: 1, unit: 'tbsp', food: 'lemon juice', notes: [], assumptions: [] }

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubEnv('VITE_WORKER_URL', 'https://worker.example/')
  fetchMock = vi.fn(async () => Response.json(LEMON))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('workerUrl', () => {
  it('trims a trailing slash', () => {
    expect(workerUrl()).toBe('https://worker.example')
  })

  it('is undefined when the variable is empty or unset', () => {
    vi.stubEnv('VITE_WORKER_URL', '')
    expect(workerUrl()).toBeUndefined()
    vi.stubEnv('VITE_WORKER_URL', '   ')
    expect(workerUrl()).toBeUndefined()
  })
})

describe('askAI', () => {
  it('POSTs the line to /parse and returns the reply', async () => {
    expect(await askAI('juice of half a lemon')).toEqual(LEMON)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://worker.example/parse')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ line: 'juice of half a lemon' })
  })

  it.each([
    [429, { error: 'paused', message: 'AI help is paused until tomorrow. You can still pick a food or enter values by hand.' }],
    [429, { error: 'busy', message: 'Too many requests. Try again in a minute.' }],
    [502, { error: 'unreadable', message: "The AI's answer didn't make sense. You can still pick a food or enter values by hand." }],
  ])('shows the Worker message for a %i %o', async (status, body) => {
    fetchMock.mockImplementation(async () => Response.json(body, { status }))
    await expect(askAI('x')).rejects.toEqual(new WorkerError(body.message))
  })

  it('shows the not-available message for a network error', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(askAI('x')).rejects.toEqual(new WorkerError(NOT_AVAILABLE))
  })

  it('shows the not-available message for a 500 that is not JSON', async () => {
    fetchMock.mockImplementation(async () => new Response('<html>oops</html>', { status: 500 }))
    await expect(askAI('x')).rejects.toEqual(new WorkerError(NOT_AVAILABLE))
  })

  it('gives up after 12 seconds with the not-available message', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    )
    const result = askAI('x').catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(12_000)
    expect(await result).toEqual(new WorkerError(NOT_AVAILABLE))
  })

  it('refuses without a Worker address, without calling fetch', async () => {
    vi.stubEnv('VITE_WORKER_URL', '')
    await expect(askAI('x')).rejects.toEqual(new WorkerError(NOT_AVAILABLE))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('searchBrands and estimateBrand', () => {
  it('POST a search and an estimate to /branded', async () => {
    fetchMock.mockImplementation(async () => Response.json({ foods: [] }))
    expect(await searchBrands('chobani')).toEqual({ foods: [] })
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({ mode: 'search', query: 'chobani' })
    await estimateBrand('chobani')
    expect((fetchMock.mock.calls[1] as [string, RequestInit])[0]).toBe('https://worker.example/branded')
    expect(JSON.parse((fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string)).toEqual({ mode: 'estimate', query: 'chobani' })
  })

  it('names brand search when a search fails without a message', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(searchBrands('chobani')).rejects.toEqual(
      new WorkerError("Brand search isn't available right now. You can still pick a food or enter values by hand."),
    )
  })
})
