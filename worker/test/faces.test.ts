import { describe, expect, it } from 'vitest'
import { faceObjectKey, faceVersion, imageType } from '../src/social/faces.ts'
import { bytes, PNG, WEBP } from './helpers.ts'

describe('imageType', () => {
  it('knows a PNG signature', () => {
    expect(imageType(PNG)).toBe('image/png')
  })

  it('knows a WebP header', () => {
    expect(imageType(WEBP)).toBe('image/webp')
  })

  it.each([
    ['an SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['HTML', bytes('<!DOCTYPE html><script>alert(1)</script>')],
    ['a JPEG', bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10], 'JFIF')],
    ['a RIFF that is not WebP', bytes('RIFF', [0x24, 0, 0, 0], 'WAVEfmt ')],
    ['a cut-off PNG signature', bytes([0x89, 0x50, 0x4e, 0x47])],
    ['nothing', new Uint8Array()],
  ])('refuses %s', (_name, data) => {
    expect(imageType(data)).toBeNull()
  })
})

describe('face keys', () => {
  it('puts a face under faces/<userId>/<version>', () => {
    expect(faceObjectKey('u-1', 'v-1')).toBe('faces/u-1/v-1')
  })

  it('exposes only the last path part as the version', () => {
    expect(faceVersion('faces/u-1/v-1')).toBe('v-1')
    expect(faceVersion(null)).toBeNull()
  })
})
