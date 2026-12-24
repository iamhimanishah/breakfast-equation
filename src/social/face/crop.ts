/** A square in image pixels: its center and side. */
export type Crop = { cx: number; cy: number; side: number }

const MIN_SIDE = 64

// The camera stage in the prototype: 640 x 480, with the oval's head centered at (320, 230).
const STAGE_W = 640
const STAGE_H = 480

/** The head around a detected face: a little above the box center, with room for hair and chin. */
export function cropFromFace(box: { x: number; y: number; width: number; height: number }): Crop {
  return { cx: box.x + box.width / 2, cy: box.y + box.height * 0.42, side: Math.max(box.width, box.height) * 1.6 }
}

/** The stage's oval mapped onto a video frame of vw x vh, shown with object-fit: cover. */
export function defaultVideoCrop(vw: number, vh: number): Crop {
  const s = Math.max(STAGE_W / vw, STAGE_H / vh)
  const ox = (STAGE_W - vw * s) / 2
  const oy = (STAGE_H - vh * s) / 2
  return { cx: (320 - ox) / s, cy: (230 - oy) / s, side: 280 / s }
}

export function centerCrop(w: number, h: number): Crop {
  return { cx: w / 2, cy: h / 2, side: Math.min(w, h) * 0.8 }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Side between 64 px and the shorter edge, moved so the square stays inside the image. */
export function clampCrop(c: Crop, w: number, h: number): Crop {
  const short = Math.min(w, h)
  const side = clamp(c.side, Math.min(MIN_SIDE, short), short)
  return { cx: clamp(c.cx, side / 2, w - side / 2), cy: clamp(c.cy, side / 2, h - side / 2), side }
}

/** Moves the crop by (dx, dy) image pixels and scales its side, then clamps. */
export function panZoom(c: Crop, dx: number, dy: number, scale: number, w: number, h: number): Crop {
  return clampCrop({ cx: c.cx + dx, cy: c.cy + dy, side: c.side * scale }, w, h)
}
