import { describe, expect, it } from 'vitest'
import { videoType } from './video-type.ts'

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))
const ftyp = (brand: string) => bytes([0, 0, 0, 0x14], 'ftyp', brand)

describe('videoType', () => {
  it.each([
    ['a WebM', bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f]), 'video/webm'],
    ['a QuickTime movie', ftyp('qt  '), 'video/quicktime'],
    ['an MP4', ftyp('isom'), 'video/mp4'],
    ['an iPhone MP4', ftyp('M4V '), 'video/mp4'],
  ])('knows %s', (_name, data, type) => {
    expect(videoType(data)).toBe(type)
  })

  it.each([
    ['a HEIC photo', ftyp('heic')],
    ['a JPEG', bytes([0xff, 0xd8, 0xff, 0xe0])],
    ['a cut-off file', bytes([0x1a, 0x45])],
    ['an empty file', bytes()],
  ])('refuses %s', (_name, data) => {
    expect(videoType(data)).toBeNull()
  })
})
