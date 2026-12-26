// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import { prepareMedia } from './media.ts'
import { useStepMedia } from './step-media-context.ts'
import { StepMediaProvider } from './step-media.tsx'

const deleted = vi.hoisted(() => vi.fn<(key: string) => Promise<void>>())
vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  uploadMedia: vi.fn(),
  // A new promise each time: a rejection nobody handles then fails the run, which a mock's own never does.
  removeMedia: async (key: string) => deleted(key),
}))
// Needs a canvas and a video player, which jsdom lacks. media.test.ts covers it.
vi.mock('./media.ts', () => ({ prepareMedia: vi.fn() }))

type Kind = 'image' | 'video'
/** Each preparation and each upload, answered by hand. An upload can still answer after it was aborted. */
let preparations: { file: File; done(blob: Blob, type?: Kind): void; refuse(e: unknown): void }[]
let uploads: { blob: Blob; signal: AbortSignal; progress(fraction: number): void; answer(key: string, type?: Kind): void; fail(e: unknown): void }[]

const PICKED = new File(['original'], 'toast.jpg', { type: 'image/jpeg' })
const SMALL = new Blob(['small'], { type: 'image/webp' })

beforeEach(() => {
  preparations = []
  uploads = []
  vi.mocked(prepareMedia)
    .mockReset()
    .mockImplementation(
      (file) => new Promise((resolve, reject) => preparations.push({ file, done: (blob, type = 'image') => resolve({ blob, type }), refuse: reject })),
    )
  vi.mocked(api.uploadMedia)
    .mockReset()
    .mockImplementation(
      (blob, onProgress, signal) =>
        new Promise((resolve, reject) =>
          uploads.push({ blob, signal: signal!, progress: onProgress!, answer: (key, type = 'image') => resolve({ key, type }), fail: reject }),
        ),
    )
  deleted.mockReset().mockResolvedValue(undefined)
  let made = 0
  URL.createObjectURL = vi.fn(() => `blob:${++made}`)
  URL.revokeObjectURL = vi.fn()
})

const mount = () =>
  renderHook(() => useStepMedia(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <StepMediaProvider>{children}</StepMediaProvider>
      </StrictMode>
    ),
  })
type Mounted = ReturnType<typeof mount>

const revoked = () => vi.mocked(URL.revokeObjectURL).mock.calls.map(([url]) => url)
const attach = ({ result }: Mounted, stepId: string) => act(() => result.current.attach(stepId, PICKED))
const prepared = (nth: number, blob = SMALL, type?: Kind) => act(async () => preparations[nth].done(blob, type))
const answered = (nth: number, key: string, type?: Kind) => act(async () => uploads[nth].answer(key, type))

/** A step with a finished upload. The nth file of the test, counted from 0. */
async function addReady(page: Mounted, stepId: string, nth: number) {
  attach(page, stepId)
  await prepared(nth)
  await answered(nth, `key-${stepId}`)
}

describe('attach', () => {
  test('prepares the file, uploads it with progress, and then has its key', async () => {
    const page = mount()
    const { result } = page
    expect(result.current).toMatchObject({ media: {}, busy: false })
    attach(page, 's1')
    expect(preparations[0].file).toBe(PICKED)
    expect(result.current).toMatchObject({ media: { s1: { status: 'preparing' } }, busy: true })
    await prepared(0)
    expect(uploads[0].blob).toBe(SMALL)
    // What is shown is the prepared file, not the one picked.
    expect(URL.createObjectURL).toHaveBeenCalledWith(SMALL)
    expect(result.current.media).toEqual({ s1: { status: 'uploading', type: 'image', url: 'blob:1', progress: 0 } })
    expect(result.current.busy).toBe(true)
    act(() => uploads[0].progress(0.4))
    expect(result.current.media).toEqual({ s1: { status: 'uploading', type: 'image', url: 'blob:1', progress: 0.4 } })
    await answered(0, 'k1')
    expect(result.current.media).toEqual({ s1: { status: 'ready', type: 'image', url: 'blob:1', key: 'k1' } })
    expect(result.current.busy).toBe(false)
    expect(revoked()).toEqual([])
  })

  test('keeps a video a video', async () => {
    const page = mount()
    attach(page, 's1')
    await prepared(0, SMALL, 'video')
    await answered(0, 'k1', 'video')
    expect(page.result.current.media.s1).toEqual({ status: 'ready', type: 'video', url: 'blob:1', key: 'k1' })
  })

  test('a refused file fails with its own sentence, and nothing is uploaded', async () => {
    const page = mount()
    attach(page, 's1')
    await act(async () => preparations[0].refuse(new api.PlainError('Videos can be up to 30 seconds.')))
    expect(page.result.current).toMatchObject({ media: { s1: { status: 'failed', message: 'Videos can be up to 30 seconds.' } }, busy: false })
    expect(uploads).toHaveLength(0)
  })

  test('a failed upload says so and frees its preview', async () => {
    const page = mount()
    attach(page, 's1')
    await prepared(0)
    await act(async () => uploads[0].fail(new api.ApiError('too_large')))
    expect(page.result.current).toMatchObject({ media: { s1: { status: 'failed', message: 'That file is too big. Try another one.' } }, busy: false })
    expect(revoked()).toEqual(['blob:1'])
  })

  test('two steps upload side by side', async () => {
    const page = mount()
    attach(page, 's1')
    attach(page, 's2')
    await prepared(0)
    await prepared(1)
    await answered(1, 'k2')
    expect(page.result.current.media).toMatchObject({ s1: { status: 'uploading' }, s2: { status: 'ready', key: 'k2' } })
    expect(page.result.current.busy).toBe(true)
  })

  test('a second file replaces the first: its upload stops, and its late answer is taken back', async () => {
    const page = mount()
    attach(page, 's1')
    await prepared(0)
    attach(page, 's1')
    expect(uploads[0].signal.aborted).toBe(true)
    expect(revoked()).toEqual(['blob:1'])
    await prepared(1)
    act(() => uploads[0].progress(0.9))
    await answered(0, 'old')
    expect(deleted).toHaveBeenCalledExactlyOnceWith('old')
    expect(page.result.current.media).toEqual({ s1: { status: 'uploading', type: 'image', url: 'blob:2', progress: 0 } })
    await answered(1, 'new')
    expect(page.result.current.media.s1).toMatchObject({ status: 'ready', key: 'new' })
  })

  test('a second file replaces a finished one, which is deleted from the Worker', async () => {
    const page = mount()
    await addReady(page, 's1', 0)
    attach(page, 's1')
    expect(deleted).toHaveBeenCalledExactlyOnceWith('key-s1')
    expect(revoked()).toEqual(['blob:1'])
    expect(page.result.current.media).toEqual({ s1: { status: 'preparing' } })
  })
})

describe('remove', () => {
  test('stops an upload, and a cancelled one is no failure', async () => {
    const page = mount()
    attach(page, 's1')
    await prepared(0)
    act(() => page.result.current.remove('s1'))
    expect(uploads[0].signal.aborted).toBe(true)
    expect(page.result.current).toMatchObject({ media: {}, busy: false })
    await act(async () => uploads[0].fail(uploads[0].signal.reason))
    expect(page.result.current.media).toEqual({})
    expect(deleted).not.toHaveBeenCalled()
    expect(revoked()).toEqual(['blob:1'])
  })

  test('a file still being prepared is never uploaded', async () => {
    const page = mount()
    attach(page, 's1')
    act(() => page.result.current.remove('s1'))
    await prepared(0)
    expect(uploads).toHaveLength(0)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(page.result.current.media).toEqual({})
  })

  test('a refusal that comes after it changes nothing', async () => {
    const page = mount()
    attach(page, 's1')
    act(() => page.result.current.remove('s1'))
    await act(async () => preparations[0].refuse(new api.PlainError('Videos can be up to 25 MB.')))
    expect(page.result.current.media).toEqual({})
  })

  test('an upload that finished all the same is taken back', async () => {
    const page = mount()
    attach(page, 's1')
    await prepared(0)
    act(() => page.result.current.remove('s1'))
    await answered(0, 'late')
    expect(deleted).toHaveBeenCalledExactlyOnceWith('late')
    expect(page.result.current.media).toEqual({})
  })

  test('takes a finished upload off the Worker, and a failure there is not shown', async () => {
    deleted.mockRejectedValue(new api.ApiError('network'))
    const page = mount()
    await addReady(page, 's1', 0)
    await addReady(page, 's2', 1)
    await act(async () => page.result.current.remove('s1'))
    expect(deleted).toHaveBeenCalledExactlyOnceWith('key-s1')
    expect(page.result.current.media).toMatchObject({ s2: { status: 'ready' } })
    expect(page.result.current.media).not.toHaveProperty('s1')
    expect(revoked()).toEqual(['blob:1'])
  })

  test('clears a failure', async () => {
    const page = mount()
    attach(page, 's1')
    await act(async () => preparations[0].refuse(new api.PlainError('No.')))
    act(() => page.result.current.remove('s1'))
    expect(page.result.current.media).toEqual({})
  })
})

describe('clear', () => {
  test('removes every step: finished uploads from the Worker, running ones by stopping them', async () => {
    const page = mount()
    await addReady(page, 's1', 0)
    attach(page, 's2')
    await prepared(1)
    act(() => page.result.current.clear())
    expect(page.result.current).toMatchObject({ media: {}, busy: false })
    expect(deleted).toHaveBeenCalledExactlyOnceWith('key-s1')
    expect(uploads[1].signal.aborted).toBe(true)
    expect(revoked()).toEqual(['blob:1', 'blob:2'])
  })

  test('with keepUploads only forgets them, since the sent recipe has them now', async () => {
    const page = mount()
    await addReady(page, 's1', 0)
    act(() => page.result.current.clear({ keepUploads: true }))
    expect(page.result.current.media).toEqual({})
    expect(deleted).not.toHaveBeenCalled()
    expect(revoked()).toEqual(['blob:1'])
  })
})

describe('when the provider goes away', () => {
  test('uploads stop, and one that finished all the same is taken back', async () => {
    const page = mount()
    attach(page, 's1')
    await prepared(0)
    page.unmount()
    expect(uploads[0].signal.aborted).toBe(true)
    await answered(0, 'late')
    expect(deleted).toHaveBeenCalledExactlyOnceWith('late')
  })

  test('each preview is freed once, whichever way it went', async () => {
    const page = mount()
    await addReady(page, 's1', 0)
    await addReady(page, 's2', 1)
    act(() => page.result.current.remove('s1'))
    page.unmount()
    expect(revoked()).toEqual(['blob:1', 'blob:2'])
  })
})
