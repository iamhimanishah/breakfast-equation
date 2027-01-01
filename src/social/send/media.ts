// Readies a step's photo or video for upload. Every refusal is a PlainError the page can show.

import { PlainError } from '../api.ts'
import { decodePhoto, toBlob } from '../face/encode.ts'
import { MAX_VIDEO_BYTES } from './limits.ts'
import { withoutLocation } from './no-location.ts'
import { videoType, type VideoType } from './video-type.ts'

const MAX_EDGE = 1600
const QUALITY = 0.85
/** Half a second over the 30 the copy says: clips trimmed to 30 s on a phone often run a few frames long. */
const MAX_VIDEO_SECONDS = 30.5
const PROBE_TIMEOUT_MS = 10_000

const BAD_PHOTO = "That photo can't be used here. Try a JPEG or PNG."

async function sniff(file: File): Promise<VideoType | null> {
  return videoType(new Uint8Array(await file.slice(0, 12).arrayBuffer()))
}

/** The photo at most 1600 px on the long edge: WebP, or JPEG where WebP can't be made. */
export async function prepareImage(file: File): Promise<Blob> {
  const canvas = await decodePhoto(file, MAX_EDGE).catch(() => {
    throw new PlainError(BAD_PHOTO)
  })
  const webp = await toBlob(canvas, 'image/webp', QUALITY)
  if (webp?.type === 'image/webp') return webp
  // JPEG has no transparency: without white behind, clear parts turn black.
  const ctx = canvas.getContext('2d')!
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const jpeg = await toBlob(canvas, 'image/jpeg', QUALITY)
  if (!jpeg) throw new PlainError(BAD_PHOTO)
  return jpeg
}

/** How long a <video> says the file is, in seconds; NaN when it can't read it, or says nothing for 10 s. */
function durationOf(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const done = (seconds: number) => {
      clearTimeout(timer)
      video.onloadedmetadata = video.onerror = null
      URL.revokeObjectURL(url)
      resolve(seconds)
    }
    const timer = setTimeout(() => done(NaN), PROBE_TIMEOUT_MS)
    video.onloadedmetadata = () => done(video.duration)
    video.onerror = () => done(NaN)
    video.preload = 'metadata'
    video.src = url
  })
}

/** The video, typed as its bytes say it is, or a refusal if it is too big, too long or unreadable. */
export async function checkVideo(file: File): Promise<File> {
  if (file.size > MAX_VIDEO_BYTES) throw new PlainError('Videos can be up to 25 MB.')
  const type = await sniff(file)
  if (!type) throw new PlainError("That file isn't a photo or video we can use.")
  const seconds = await durationOf(file)
  if (!Number.isFinite(seconds)) throw new PlainError("That video can't be used here. Try another one.")
  if (seconds > MAX_VIDEO_SECONDS) throw new PlainError('Videos can be up to 30 seconds.')
  return file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified })
}

/** The video without the place it was filmed. The very same file when there is none to take out. */
async function withoutPlace(file: File): Promise<File> {
  if (file.type === 'video/webm') return file
  const bytes = new Uint8Array(await file.arrayBuffer())
  const clean = withoutLocation(bytes) as Uint8Array<ArrayBuffer>
  return clean === bytes ? file : new File([clean], file.name, { type: file.type, lastModified: file.lastModified })
}

/** Readies a chosen file, whichever it is. */
export async function prepareMedia(file: File): Promise<{ blob: Blob; type: 'image' | 'video' }> {
  if (file.type.startsWith('video/') || (await sniff(file))) return { blob: await withoutPlace(await checkVideo(file)), type: 'video' }
  return { blob: await prepareImage(file), type: 'image' }
}
