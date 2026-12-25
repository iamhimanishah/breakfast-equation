/** Step photos and videos: what an upload may be, how large, and where it lives in R2. */

import { imageType } from './faces.ts'

export type MediaKind = 'image' | 'video'

/** The largest upload of each kind, in bytes. */
export const MAX_MEDIA_BYTES: Record<MediaKind, number> = { image: 5 * 1024 * 1024, video: 25 * 1024 * 1024 }

/** mediaType needs at most this many leading bytes. */
export const SNIFF_BYTES = 12

/** The Content-Types an upload may declare. A Map, so no inherited key like "toString" can match. */
const KINDS = new Map<string, MediaKind>([
  ['image/jpeg', 'image'],
  ['image/png', 'image'],
  ['image/webp', 'image'],
  ['video/mp4', 'video'],
  ['video/quicktime', 'video'],
  ['video/webm', 'video'],
])

const JPEG = [0xff, 0xd8, 0xff]
/** The EBML header every WebM starts with. */
const WEBM = [0x1a, 0x45, 0xdf, 0xa3]
/** Major brands of MP4 video. HEIC and AVIF photos and 3GP videos share the box format, so brands are listed, not guessed. */
const MP4_BRANDS = ['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VH', 'M4VP', 'MSNV']

/** The kind an allowed Content-Type stands for, or null for any other type. */
export function mediaKind(contentType: string): MediaKind | null {
  return KINDS.get(contentType) ?? null
}

/** What the bytes start with, or null for anything that is not an allowed photo or video. */
export function mediaType(bytes: Uint8Array): { kind: MediaKind; contentType: string } | null {
  if (startsWith(bytes, JPEG)) return { kind: 'image', contentType: 'image/jpeg' }
  const image = imageType(bytes)
  if (image) return { kind: 'image', contentType: image }
  if (startsWith(bytes, WEBM)) return { kind: 'video', contentType: 'video/webm' }
  // MP4 and QuickTime: a 4-byte box size, then the ftyp box's type and its major brand.
  if (ascii(bytes, 4) === 'ftyp') {
    const brand = ascii(bytes, 8)
    if (brand === 'qt  ') return { kind: 'video', contentType: 'video/quicktime' }
    if (MP4_BRANDS.includes(brand)) return { kind: 'video', contentType: 'video/mp4' }
  }
  return null
}

/** The R2 key of one of a user's uploads. Clients only ever see `id`. */
export function mediaObjectKey(userId: string, id: string): string {
  return `media/${userId}/${id}`
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((b, i) => bytes[i] === b)
}

/** Four bytes from `at` as text; shorter when the bytes run out. */
function ascii(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4))
}
