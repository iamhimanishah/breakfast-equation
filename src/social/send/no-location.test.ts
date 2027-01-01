import { describe, expect, it } from 'vitest'
import { withoutLocation } from './no-location.ts'

// A small atom builder. Strings are Latin-1, so '©' is the byte A9.
type Part = string | number[] | Uint8Array
const join = (...parts: Part[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : [...p])))
const u16 = (n: number) => [(n >>> 8) & 255, n & 255]
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n)]
const atom = (type: Part, ...body: Part[]) => {
  const payload = join(...body)
  return join(u32(8 + payload.length), type, payload)
}
/** The same atom with its size given as a 64-bit largesize. */
const atom64 = (type: Part, ...body: Part[]) => {
  const payload = join(...body)
  return join(u32(1), type, u32(0), u32(16 + payload.length), payload)
}
const ftyp = (brand: string) => atom('ftyp', brand, u32(0), brand)
const hdlr = atom('hdlr', u32(0), u32(0), 'mdta', u32(0), u32(0), u32(0), [0])
const data = (value: string) => atom('data', u32(1), u32(0), value)
const text = (value: string) => join(u16(value.length), u16(0x15c7), value)
const xyz = (value: string) => atom('©xyz', text(value))
const keys = (...names: string[]) => atom('keys', u32(0), u32(names.length), ...names.map((n) => atom('mdta', n)))
const item = (index: number, value: string) => atom(u32(index), data(value))

const PLACE = '+37.3349-122.0090/'
const blank = (s: string) => ' '.repeat(s.length)

const MEDIA = 'the pictures and sound'
/** A track whose chunk offset points at `offset`. */
const trak = (offset: number) =>
  atom('trak', atom('mdia', atom('minf', atom('stbl', atom('stco', u32(0), u32(1), u32(offset))))))

/** What `build` makes with the place in it has to come out as what it makes with spaces there. */
function expectBlanked(build: (place: string) => Uint8Array, place = PLACE) {
  const input = build(place)
  const copy = input.slice()
  const output = withoutLocation(input)
  expect(output).toEqual(build(blank(place)))
  expect(output).toHaveLength(input.length)
  expect(input).toEqual(copy)
}

describe('withoutLocation', () => {
  it('blanks the text of moov/udta/©xyz', () => {
    expectBlanked((place) => join(ftyp('qt  '), atom('moov', atom('udta', xyz(place)))))
  })

  it.each([
    ['after', false],
    ['before', true],
  ])('leaves the media and its offsets alone with mdat %s moov', (_where, first) => {
    const build = (place: string) => {
      const head = ftyp('isom')
      const mdat = atom('mdat', MEDIA)
      const moov = (offset: number) => atom('moov', trak(offset), atom('udta', xyz(place)))
      if (first) return join(head, mdat, moov(head.length + 8))
      return join(head, moov(head.length + moov(0).length + 8), mdat)
    }
    expectBlanked(build)
    const output = withoutLocation(build(PLACE))
    const stco = String.fromCharCode(...output).indexOf('stco')
    const offset = new DataView(output.buffer).getUint32(stco + 12)
    expect(String.fromCharCode(...output.subarray(offset, offset + MEDIA.length))).toBe(MEDIA)
  })

  it('blanks every location key of an iPhone video and no other', () => {
    const name = 'Home'
    const build = (place: string) =>
      join(
        ftyp('qt  '),
        atom(
          'moov',
          atom(
            'meta',
            hdlr,
            keys(
              'com.apple.quicktime.location.ISO6709',
              'com.apple.quicktime.make',
              'com.apple.quicktime.location.name',
            ),
            atom('ilst', item(1, place), item(2, 'Apple'), item(3, place === PLACE ? name : blank(name))),
          ),
        ),
      )
    expectBlanked(build)
  })

  it('blanks ©xyz in the ilst of an ISO meta', () => {
    expectBlanked((place) =>
      join(ftyp('mp42'), atom('moov', atom('udta', atom('meta', u32(0), hdlr, atom('ilst', atom('©xyz', data(place))))))),
    )
  })

  /** A 3GPP location: version and flags, then language, name, role, three 16.16 numbers, body and notes. */
  const VERSION_FLAGS = [1, 0, 0, 2]
  const PLACED = join(
    u16(0x15c7),
    'Home\0',
    [1],
    u32(0xff85ff4a), // longitude -122.0028
    u32(0x00255604), // latitude 37.3360
    u32(0x001e0000), // altitude 30
    'earth\0',
    'by the door\0',
  )
  const ZEROS = new Uint8Array(PLACED.length)

  it.each([
    ['moov/udta', (loci: Uint8Array) => atom('udta', loci)],
    ['moov/trak/udta', (loci: Uint8Array) => atom('trak', atom('udta', loci))],
  ])('zeroes %s/loci after its version and flags', (_path, wrap) => {
    const build = (body: Uint8Array) =>
      join(ftyp('isom'), atom('moov', trak(8), wrap(atom('loci', VERSION_FLAGS, body))), atom('mdat', MEDIA))
    const input = build(PLACED)
    const copy = input.slice()
    const output = withoutLocation(input)
    expect(output).toEqual(build(ZEROS))
    expect(output).toHaveLength(input.length)
    expect(input).toEqual(copy)
  })

  it('reads an ISO meta whose first child is not hdlr', () => {
    expectBlanked((place) =>
      join(
        ftyp('mp42'),
        atom('moov', atom('udta', atom('meta', u32(0), atom('free'), hdlr, atom('ilst', atom('©xyz', data(place)))))),
      ),
    )
  })

  it('reads 64-bit sizes', () => {
    expectBlanked((place) => join(ftyp('isom'), atom64('mdat', MEDIA), atom64('moov', atom64('udta', xyz(place)))))
  })

  it('takes a top-level size of 0 as running to the end', () => {
    expectBlanked((place) => {
      const moov = atom('moov', atom('udta', xyz(place)))
      moov.set(u32(0))
      return join(ftyp('isom'), moov)
    })
  })

  it('reads past the zero that can end a QuickTime udta', () => {
    expectBlanked((place) => join(ftyp('qt  '), atom('moov', atom('udta', xyz(place), u32(0)))))
  })

  const VERSION_FLAGS_ONLY = [0, 0, 0, 0]
  /** `bytes` with its first four replaced by a size. */
  const sized = (bytes: Uint8Array, size: number) => join(u32(size), bytes.subarray(4))
  const located = atom('moov', atom('udta', xyz(PLACE)))
  /** `count` trak atoms, each inside the one before. */
  const nested = (count: number) =>
    join(...Array.from({ length: count }, (_, i) => join(u32(8 * (count - i)), 'trak')))
  const key = 'com.apple.quicktime.location.ISO6709'
  /** A QuickTime file with a location in a meta, given that meta's keys and ilst. */
  const inMeta = (...children: Uint8Array[]) => join(ftyp('qt  '), atom('moov', atom('meta', hdlr, ...children)))

  it.each([
    ['has a size of 0 inside meta', inMeta(keys(key), sized(atom('ilst', item(1, PLACE)), 0))],
    [
      'has a size of 0 inside keys',
      inMeta(atom('keys', u32(0), u32(1), sized(atom('mdta', key), 0)), atom('ilst', item(1, PLACE))),
    ],
    ['has a size of 0 inside an ilst item', inMeta(keys(key), atom('ilst', atom(u32(1), sized(data(PLACE), 0))))],
    ['has atoms nested far too deep', join(ftyp('isom'), atom('moov', atom('udta', xyz(PLACE)), nested(20_000)))],
    ['has no location', join(ftyp('isom'), atom('moov', trak(0), atom('udta', atom('©nam', text('Eggs')))))],
    [
      'has only other keys',
      join(ftyp('qt  '), atom('moov', atom('meta', hdlr, keys('com.apple.quicktime.make'), atom('ilst', item(1, 'Apple'))))),
    ],
    ['has its loci already zeroed', join(ftyp('isom'), atom('moov', atom('udta', atom('loci', VERSION_FLAGS_ONLY, [0, 0, 0]))))],
    [
      'has a loci too short for its version and flags',
      join(ftyp('isom'), atom('moov', atom('udta', xyz(PLACE), atom('loci', [0, 0, 0])))),
    ],
    ['has its location already blank', join(ftyp('isom'), atom('moov', atom('udta', xyz(blank(PLACE)))))],
    ['has ©xyz outside moov only', join(ftyp('isom'), atom('udta', xyz(PLACE)))],
    ['is cut short', join(ftyp('isom'), located).slice(0, -1)],
    ['is cut short after moov', join(ftyp('isom'), located, atom('mdat', MEDIA).slice(0, -1))],
    ['has a child running past its parent', join(ftyp('isom'), atom('moov', atom('udta', xyz(PLACE)), sized(atom('free'), 9)))],
    ['has a child shorter than its header', join(ftyp('isom'), atom('moov', atom('udta', xyz(PLACE)), sized(atom('free'), 7)))],
    ['has a size of 0 inside moov', join(ftyp('isom'), atom('moov', atom('udta', xyz(PLACE)), sized(atom('free'), 0)))],
    ['is WebM', join([0x1a, 0x45, 0xdf, 0xa3], located)],
    ['is no video', join('not a video at all', located)],
    ['is empty', new Uint8Array()],
  ])('returns the very same bytes for a file that %s', (_what, input) => {
    const copy = input.slice()
    expect(withoutLocation(input)).toBe(input)
    expect(input).toEqual(copy)
  })
})
