/** Step photos and videos: what an upload may be, how large, and where it lives in and goes to and from R2. */

import { MAX_VIDEO_BYTES } from '../../../src/social/send/limits.ts'
import { videoType } from '../../../src/social/send/video-type.ts'
import type { Env } from '../env.ts'
import { imageType } from './faces.ts'

export type MediaKind = 'image' | 'video'

/** The largest upload of each kind, in bytes. */
export const MAX_MEDIA_BYTES: Record<MediaKind, number> = { image: 5 * 1024 * 1024, video: MAX_VIDEO_BYTES }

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

/** The kind an allowed Content-Type stands for, or null for any other type. */
export function mediaKind(contentType: string): MediaKind | null {
  return KINDS.get(contentType) ?? null
}

/** What the bytes start with, or null for anything that is not an allowed photo or video. */
export function mediaType(bytes: Uint8Array): { kind: MediaKind; contentType: string } | null {
  if (startsWith(bytes, JPEG)) return { kind: 'image', contentType: 'image/jpeg' }
  const image = imageType(bytes)
  if (image) return { kind: 'image', contentType: image }
  const video = videoType(bytes)
  return video ? { kind: 'video', contentType: video } : null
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

/**
 * Stores the body in R2: `head`, the bytes already read for the magic-byte check, then `rest`. The bytes
 * stream straight through, so a 25 MB video is never held in memory: R2 needs a stream of known length
 * (the Content-Length), which FixedLengthStream gives, and it errors on more or fewer bytes than that.
 * Throws when anything fails. A failed upload leaves no object.
 */
export async function storeBody(
  env: Env,
  key: string,
  contentType: string,
  head: Uint8Array,
  rest: ReadableStream<Uint8Array>,
  length: number,
): Promise<void> {
  const options = { httpMetadata: { contentType } }
  const { readable, writable } = new FixedLengthStream(length)
  const [put, piped] = await Promise.allSettled([
    env.MEDIA.put(key, readable, options).catch((e: unknown) => {
      // A put that fails before reading would leave the write waiting for a reader: cancelling the stream stops it.
      readable.cancel(e).catch(() => {})
      throw e
    }),
    pipe(head, rest, writable),
  ])
  // R2 can resolve the put before the body fails. That object would get no row, so no row-based cleanup finds it.
  if (piped.status === 'rejected' && put.status === 'fulfilled') await deleteObject(env, key, key.slice(0, key.lastIndexOf('/')))
  if (put.status === 'rejected') throw put.reason
  if (piped.status === 'rejected') throw piped.reason
}

/**
 * Writes `head` and then `rest` to `writable`, and closes it. The runtime moves `rest` itself: a loop here
 * would run for every chunk, and Cloudflare's free plan allows 10 ms of Worker code per request.
 */
async function pipe(head: Uint8Array, rest: ReadableStream<Uint8Array>, writable: WritableStream<Uint8Array>): Promise<void> {
  const writer = writable.getWriter()
  try {
    await writer.write(head)
  } catch (e) {
    // pipeTo would cancel the rest of the body, but it hasn't started yet.
    await rest.cancel(e)
    throw e
  }
  writer.releaseLock()
  await rest.pipeTo(writable)
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((b, i) => bytes[i] === b)
}
