/** What a video file is, told from its first bytes. Names and declared types lie. The Worker reads this too. */

export type VideoType = 'video/mp4' | 'video/quicktime' | 'video/webm'

/** The EBML header every WebM starts with. */
const WEBM = [0x1a, 0x45, 0xdf, 0xa3]
/** Major brands of MP4 video. HEIC and AVIF photos and 3GP videos share the box format, so brands are listed, not guessed. */
const MP4_BRANDS = ['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso7', 'iso8', 'iso9', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VH', 'M4VP', 'MSNV']

/** The video type the leading bytes stand for, or null. Needs at most the first 12. */
export function videoType(bytes: Uint8Array): VideoType | null {
  if (WEBM.every((b, i) => bytes[i] === b)) return 'video/webm'
  // MP4 and QuickTime: a 4-byte box size, then the ftyp box's type and its major brand.
  if (ascii(bytes, 4) !== 'ftyp') return null
  const brand = ascii(bytes, 8)
  if (brand === 'qt  ') return 'video/quicktime'
  return MP4_BRANDS.includes(brand) ? 'video/mp4' : null
}

/** Four bytes from `at` as text; shorter when the bytes run out. */
function ascii(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4))
}
