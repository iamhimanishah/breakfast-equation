// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlainError } from '../api.ts'
import { checkVideo, prepareImage, prepareMedia } from './media.ts'

const NOT_MEDIA = "That file isn't a photo or video we can use."
const BAD_PHOTO = "That photo can't be used here. Try a JPEG or PNG."
const BAD_VIDEO = "That video can't be used here. Try another one."
const TOO_LONG = 'Videos can be up to 30 seconds.'
const TOO_BIG = 'Videos can be up to 25 MB.'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const MP4 = new Uint8Array([0, 0, 0, 0x14, ...ascii('ftypisom')])
const MOV = new Uint8Array([0, 0, 0, 0x14, ...ascii('ftypqt  ')])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])

const createObjectURL = vi.fn(() => 'blob:picked')
const revokeObjectURL = vi.fn()

/** Makes every <video> answer a new src as a browser would: metadata with this duration, an error, or nothing. */
function videoAnswers(answer: number | 'error' | 'nothing') {
  vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(typeof answer === 'number' ? answer : NaN)
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLMediaElement) {
    if (answer === 'nothing') return
    queueMicrotask(() => this.dispatchEvent(new Event(answer === 'error' ? 'error' : 'loadedmetadata')))
  })
}

beforeEach(() => {
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
  videoAnswers(10)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  createObjectURL.mockClear()
  revokeObjectURL.mockClear()
})

describe('checkVideo', () => {
  const video = (bytes: Uint8Array<ArrayBuffer> = MP4, type = 'video/mp4', size?: number) => {
    const file = new File([bytes], 'clip.mp4', { type, lastModified: 7 })
    if (size !== undefined) Object.defineProperty(file, 'size', { value: size })
    return file
  }

  it('passes a short video through as it is', async () => {
    const file = video()
    expect(await checkVideo(file)).toBe(file)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:picked')
  })

  it('takes exactly 25 MB', async () => {
    await expect(checkVideo(video(MP4, 'video/mp4', 26_214_400))).resolves.toBeTruthy()
  })

  it('refuses a byte over 25 MB, before reading it', async () => {
    const result = checkVideo(video(JPEG, 'video/mp4', 26_214_401))
    await expect(result).rejects.toThrow(TOO_BIG)
    await expect(result).rejects.toBeInstanceOf(PlainError)
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('refuses a file that only claims to be a video', async () => {
    await expect(checkVideo(video(JPEG))).rejects.toThrow(NOT_MEDIA)
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it.each([
    ['', 'a file with no type'],
    ['video/mp4', 'a QuickTime file called .mp4'],
  ])('gives the type %j of %s its real one', async (type) => {
    const checked = await checkVideo(video(MOV, type))
    expect(checked).toBeInstanceOf(File)
    expect(checked).toMatchObject({ type: 'video/quicktime', name: 'clip.mp4', lastModified: 7, size: MOV.length })
  })

  it('allows the few frames over that a trimmed clip has', async () => {
    videoAnswers(30.5)
    await expect(checkVideo(video())).resolves.toBeTruthy()
  })

  it('refuses a longer video, and releases it', async () => {
    videoAnswers(30.6)
    await expect(checkVideo(video())).rejects.toThrow(TOO_LONG)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:picked')
  })

  it.each([['error' as const], [Infinity], [NaN]])('refuses a video that gives %s', async (answer) => {
    videoAnswers(answer)
    await expect(checkVideo(video())).rejects.toThrow(BAD_VIDEO)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:picked')
  })

  it('gives up on a video that says nothing for 10 seconds', async () => {
    videoAnswers('nothing')
    vi.useFakeTimers()
    let failure: unknown
    void checkVideo(video()).catch((e: unknown) => (failure = e))
    // Reading the first bytes comes before the wait, and takes real turns of the event loop.
    await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(9_000)
    expect(failure).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(failure).toMatchObject({ message: BAD_VIDEO })
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:picked')
  })

  it('leaves no timer behind', async () => {
    vi.useFakeTimers()
    await checkVideo(video())
    expect(vi.getTimerCount()).toBe(0)
  })
})

/** Stands in for the browser's image decoder and canvas, which jsdom lacks. Returns what was drawn and encoded. */
function browser({ width = 4000, height = 3000, encodes = ['image/webp', 'image/jpeg'] } = {}) {
  const log: unknown[] = []
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = width
      naturalHeight = height
      onload?: () => void
      onerror?: () => void
      set src(_url: string) {
        queueMicrotask(() => (width ? this.onload?.() : this.onerror?.()))
      }
    },
  )
  const ctx = {
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    drawImage: () => log.push('draw'),
    fillRect: (...box: number[]) => log.push(['fill', ctx.fillStyle, ctx.globalCompositeOperation, ...box]),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type, quality) {
    log.push(['encode', type, quality, this.width, this.height])
    // A browser that can't make the type asked for hands back a PNG.
    const made = encodes.includes(type!) ? type! : encodes.length ? 'image/png' : null
    done(made === null ? null : new Blob(['x'], { type: made }))
  })
  return log
}

const photo = () => new File([JPEG], 'toast.jpg', { type: 'image/jpeg' })

describe('prepareImage', () => {
  it('draws the photo at most 1600 px on the long edge and encodes WebP', async () => {
    const log = browser()
    expect((await prepareImage(photo())).type).toBe('image/webp')
    expect(log).toEqual(['draw', ['encode', 'image/webp', 0.85, 1600, 1200]])
  })

  it('paints white behind the picture and encodes JPEG where WebP cannot be made', async () => {
    const log = browser({ width: 800, height: 600, encodes: ['image/jpeg'] })
    expect((await prepareImage(photo())).type).toBe('image/jpeg')
    expect(log).toEqual([
      'draw',
      ['encode', 'image/webp', 0.85, 800, 600],
      ['fill', '#fff', 'destination-over', 0, 0, 800, 600],
      ['encode', 'image/jpeg', 0.85, 800, 600],
    ])
  })

  it.each([
    ['cannot be decoded', { width: 0 }],
    ['cannot be encoded', { encodes: [] }],
  ])('refuses a photo that %s', async (_what, options) => {
    browser(options)
    const result = prepareImage(photo())
    await expect(result).rejects.toThrow(BAD_PHOTO)
    await expect(result).rejects.toBeInstanceOf(PlainError)
  })
})

describe('prepareMedia', () => {
  it('takes a file that starts like a video as one, whatever its type says', async () => {
    const { blob, type } = await prepareMedia(new File([MOV], 'IMG_1.jpg', { type: 'image/jpeg' }))
    expect(type).toBe('video')
    expect(blob.type).toBe('video/quicktime')
  })

  it('takes the location out of a video, keeping its type and first bytes', async () => {
    const box = (name: string, ...body: number[]) => [0, 0, 0, 8 + body.length, ...ascii(name), ...body]
    const head = box('ftyp', ...ascii('qt  '))
    const clip = (place: string) =>
      new Uint8Array([...head, ...box('moov', ...box('udta', ...box('\xa9xyz', 0, place.length, 0, 0, ...ascii(place))))])
    const file = new File([clip('+37.3-122.0/')], 'IMG_2.mov', { type: '', lastModified: 7 })
    const { blob, type } = await prepareMedia(file)
    expect(type).toBe('video')
    expect(blob).toMatchObject({ type: 'video/quicktime', name: 'IMG_2.mov', lastModified: 7 })
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(clip(' '.repeat(12)))
  })

  it('hands back the very file when a video has no location', async () => {
    const file = new File([MP4], 'clip.mp4', { type: 'video/mp4' })
    expect((await prepareMedia(file)).blob).toBe(file)
  })

  it('checks a file typed as a video as one', async () => {
    await expect(prepareMedia(new File([JPEG], 'clip.avi', { type: 'video/x-msvideo' }))).rejects.toThrow(NOT_MEDIA)
  })

  it('prepares anything else as a photo', async () => {
    browser()
    const { blob, type } = await prepareMedia(photo())
    expect(type).toBe('image')
    expect(blob.type).toBe('image/webp')
  })
})
