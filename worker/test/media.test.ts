import { describe, expect, it } from 'vitest'
import { mediaKind, mediaObjectKey, mediaType } from '../src/social/media.ts'
import { bytes, ftyp, JPEG, MOV, MP4, PNG, WEBM, WEBP } from './helpers.ts'

describe('mediaType', () => {
  it.each([
    ['a JPEG', JPEG, 'image', 'image/jpeg'],
    ['a PNG', PNG, 'image', 'image/png'],
    ['a WebP', WEBP, 'image', 'image/webp'],
    ['a WebM', WEBM, 'video', 'video/webm'],
    ['a QuickTime movie', MOV, 'video', 'video/quicktime'],
    ['an MP4 with the isom brand', MP4, 'video', 'video/mp4'],
    ...['iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso7', 'iso8', 'iso9', 'mp41', 'mp42', 'avc1', 'M4V ', 'MSNV'].map((brand) => [`an MP4 with the ${brand} brand`, ftyp(brand), 'video', 'video/mp4']),
  ])('knows %s', (_name, data, kind, contentType) => {
    expect(mediaType(data as Uint8Array)).toEqual({ kind, contentType })
  })

  it.each([
    ['HTML', bytes('<!DOCTYPE html><script>alert(1)</script>')],
    ['an SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['a PDF', bytes('%PDF-1.7\n%\xe2\xe3\xcf\xd3')],
    ['an empty buffer', new Uint8Array()],
    ['a GIF', bytes('GIF89a')],
    // HEIC and AVIF photos and 3GP videos use the same box format as MP4.
    ['a HEIC photo', ftyp('heic')],
    ['an AVIF photo', ftyp('avif')],
    ['a 3GP video', ftyp('3gp4')],
    ['ftyp at the wrong offset', bytes('ftypisom')],
    ['a cut-off ftyp box', bytes([0, 0, 0, 0x14], 'ftyp', 'is')],
    ['a cut-off JPEG signature', bytes([0xff, 0xd8])],
    ['a RIFF that is not WebP', bytes('RIFF', [0x24, 0, 0, 0], 'AVI LIST')],
  ])('refuses %s', (_name, data) => {
    expect(mediaType(data)).toBeNull()
  })
})

describe('mediaKind', () => {
  it.each([
    ['image/jpeg', 'image'],
    ['image/png', 'image'],
    ['image/webp', 'image'],
    ['video/mp4', 'video'],
    ['video/quicktime', 'video'],
    ['video/webm', 'video'],
  ])('takes %s as a %s', (type, kind) => {
    expect(mediaKind(type)).toBe(kind)
  })

  it.each(['image/svg+xml', 'image/gif', 'text/html', 'application/octet-stream', 'video/3gpp', '', 'toString', 'constructor'])('refuses %j', (type) => {
    expect(mediaKind(type)).toBeNull()
  })
})

describe('media keys', () => {
  it('puts an upload under media/<userId>/<id>', () => {
    expect(mediaObjectKey('u-1', 'id-1')).toBe('media/u-1/id-1')
  })
})
