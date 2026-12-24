/** Face images: what a stored face may be, and where it lives in R2. */

export type FaceType = 'image/webp' | 'image/png'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** The image type the bytes start with, or null for anything that is not a PNG or WebP. */
export function imageType(bytes: Uint8Array): FaceType | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return 'image/png'
  // RIFF, a 4-byte size, then WEBP.
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes.subarray(8), ascii('WEBP'))) return 'image/webp'
  return null
}

/** The R2 key of one version of a user's face. */
export function faceObjectKey(userId: string, version: string): string {
  return `faces/${userId}/${version}`
}

/** The opaque version clients see, from a stored R2 key. */
export function faceVersion(key: string | null): string | null {
  return key === null ? null : (key.split('/').at(-1) ?? null)
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((b, i) => bytes[i] === b)
}

function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0))
}
