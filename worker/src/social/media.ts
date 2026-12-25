/** Step photos and videos: what an upload may be, how large, and where it lives in and goes to and from R2. */

import type { Env } from '../env.ts'
import { readAll, type Reader } from './body.ts'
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

/**
 * Best effort: a leftover object costs storage, not privacy. Logs only `prefix`, the object's folder and
 * owner (`faces/<userId>` or `media/<userId>`), never the key or bytes.
 */
export async function deleteObject(env: Env, key: string, prefix: string): Promise<void> {
  try {
    await env.MEDIA.delete(key)
  } catch (e) {
    console.error(JSON.stringify({ why: 'R2 delete failed', prefix, error: e instanceof Error ? e.name : 'unknown' }))
  }
}

/** The body passed its cap or its declared length. */
class TooLarge extends Error {}

/**
 * Stores the body in R2, starting with `head`, the bytes already read for the magic-byte check. With a
 * Content-Length the bytes stream straight through, so a 25 MB video is never held in memory: R2 needs a
 * stream of known length, which FixedLengthStream gives, and it errors on more or fewer bytes than that.
 * Without a Content-Length the body is read into memory first, up to `max`. Returns the size stored, or
 * null, with nothing stored, once the body passes `max` or its declared length.
 */
export async function storeBody(
  env: Env,
  key: string,
  contentType: string,
  reader: Reader,
  head: Uint8Array,
  length: number | null,
  max: number,
): Promise<number | null> {
  const options = { httpMetadata: { contentType } }
  if (length === null) {
    const bytes = await readAll(reader, max, [head])
    if (!bytes) return null
    await env.MEDIA.put(key, bytes, options)
    return bytes.byteLength
  }
  const { readable, writable } = new FixedLengthStream(length)
  const [put, pumped] = await Promise.allSettled([
    env.MEDIA.put(key, readable, options).catch((e: unknown) => {
      // A put that fails before reading would leave the pump waiting for a reader: cancelling the stream stops it.
      readable.cancel(e).catch(() => {})
      throw e
    }),
    pump(reader, head, writable.getWriter(), length),
  ])
  // The pump errors the stream before any byte past `length`, so R2 stores nothing.
  if (pumped.status === 'rejected' && pumped.reason instanceof TooLarge) return null
  if (put.status === 'rejected') throw put.reason
  if (pumped.status === 'rejected') throw pumped.reason
  return length
}

/** Writes `head` and then the rest of the body to `writer`, and closes it. Throws TooLarge past `limit` bytes. */
async function pump(reader: Reader, head: Uint8Array, writer: WritableStreamDefaultWriter<ArrayBufferView>, limit: number): Promise<void> {
  try {
    let size = head.byteLength
    await writer.write(head)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new TooLarge()
      await writer.write(value)
    }
    await writer.close()
  } catch (e) {
    // Error both ends: R2 gives up on the object, and the rest of the body is not read.
    await Promise.allSettled([writer.abort(e), reader.cancel()])
    throw e
  }
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((b, i) => bytes[i] === b)
}

/** Four bytes from `at` as text; shorter when the bytes run out. */
function ascii(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4))
}
