import { cropFromFace, type Crop } from './crop.ts'

// Browser-only helpers (canvas, Image, FaceDetector). jsdom has none of these, so they are checked
// in a real browser rather than in unit tests.

const HEAD = 256
const MAX_EDGE = 1400

type FaceDetectorLike = { detect(src: CanvasImageSource): Promise<{ boundingBox: DOMRectReadOnly }[]> }

declare global {
  interface Window {
    FaceDetector?: new (options: { fastMode: boolean; maxDetectedFaces: number }) => FaceDetectorLike
  }
}

export function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** The crop as a 256 x 256 head with a soft round edge: WebP, or PNG where WebP can't be made. */
export async function encodeHead(src: CanvasImageSource, crop: Crop): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = HEAD
  canvas.height = HEAD
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas')
  const half = crop.side / 2
  ctx.drawImage(src, crop.cx - half, crop.cy - half, crop.side, crop.side, 0, 0, HEAD, HEAD)
  ctx.globalCompositeOperation = 'destination-in'
  const fade = ctx.createRadialGradient(HEAD / 2, HEAD / 2, HEAD * 0.36, HEAD / 2, HEAD / 2, HEAD / 2)
  fade.addColorStop(0, 'rgba(0,0,0,1)')
  fade.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, HEAD, HEAD)
  // A browser without a WebP encoder hands back a PNG for the WebP request.
  const webp = await toBlob(canvas, 'image/webp', 0.85)
  if (webp?.type === 'image/webp') return webp
  const png = await toBlob(canvas, 'image/png')
  if (!png) throw new Error('Could not encode')
  return png
}

/** The detected face's head crop, or the fallback when there is no detector, no face or an error. */
export async function locateHead(src: HTMLCanvasElement, fallback: Crop): Promise<Crop> {
  if (typeof window.FaceDetector !== 'function') return fallback
  try {
    const faces = await new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 }).detect(src)
    return faces[0] ? cropFromFace(faces[0].boundingBox) : fallback
  } catch {
    return fallback
  }
}

/** The size scaled down so its long edge is at most `maxEdge`. A small size stays as it is. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const k = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

/** Decodes a chosen file onto a canvas, at most `maxEdge` px on the long edge. Rejects if it can't. */
export function decodePhoto(file: File, maxEdge = MAX_EDGE): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      const canvas = document.createElement('canvas')
      Object.assign(canvas, fitWithin(img.naturalWidth, img.naturalHeight, maxEdge))
      const ctx = canvas.getContext('2d')
      if (!ctx || !img.naturalWidth) {
        reject(new Error('Could not decode'))
        return
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not decode'))
    }
    img.src = url
  })
}
