import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { clampCrop, panZoom, type Crop } from './crop.ts'

const VIEW = 512 // the canvas's drawing size; CSS sets its shown size
const MAX_ZOOM = 4
const KEY_STEP = 0.05 // of the crop side, per arrow key press

type Props = {
  image: CanvasImageSource
  width: number
  height: number
  initial: Crop
  onDone(crop: Crop): void
  onCancel(): void
}

const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/**
 * Shows the crop of an uploaded photo inside a circle. Dragging or the arrow keys move the photo;
 * the slider zooms. The crop stays inside the photo.
 */
export default function UploadCrop({ image, width, height, initial, onDone, onCancel }: Props) {
  const [crop, setCrop] = useState(() => clampCrop(initial, width, height))
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const hintId = useId()
  const keysId = useId()
  const zoomId = useId()
  const short = Math.min(width, height)
  const maxZoom = Math.max(1, Math.min(MAX_ZOOM, short / 64))

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const half = crop.side / 2
    ctx.clearRect(0, 0, VIEW, VIEW)
    ctx.drawImage(image, crop.cx - half, crop.cy - half, crop.side, crop.side, 0, 0, VIEW, VIEW)
  }, [image, crop])

  // Moving the photo by (dx, dy) of the shown square moves the crop the other way.
  function movePhoto(dx: number, dy: number, shown: number) {
    setCrop((c) => panZoom(c, (-dx * c.side) / shown, (-dy * c.side) / shown, 1, width, height))
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const shown = e.currentTarget.getBoundingClientRect().width
    if (shown > 0) movePhoto(e.clientX - d.x, e.clientY - d.y, shown)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }

  function onPointerUp() {
    drag.current = null
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const dir = KEYS[e.key]
    if (!dir) return
    e.preventDefault()
    movePhoto(dir[0] * KEY_STEP, dir[1] * KEY_STEP, 1)
  }

  function onZoom(value: number) {
    setCrop((c) => clampCrop({ ...c, side: short / value }, width, height))
  }

  return (
    <>
      <div
        className="crop-area"
        role="group"
        aria-label="Photo position"
        aria-describedby={`${hintId} ${keysId}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <canvas ref={canvas} className="crop-canvas" width={VIEW} height={VIEW} aria-hidden="true" />
        <div className="crop-ring" aria-hidden="true" />
      </div>
      <p id={hintId} className="crop-hint">
        Drag to move, use the slider to zoom
      </p>
      {/* Read out with the hint; aria-describedby can point at hidden text. */}
      <p id={keysId} hidden>
        Arrow keys move the photo.
      </p>
      <div className="crop-zoom">
        <label className="lbl" htmlFor={zoomId}>
          Zoom
        </label>
        <input
          id={zoomId}
          type="range"
          min={1}
          max={maxZoom}
          step={0.01}
          value={short / crop.side}
          onChange={(e) => onZoom(Number(e.target.value))}
        />
      </div>
      <div className="onboard-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          Back
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onDone(crop)}>
          Use this photo
        </button>
      </div>
    </>
  )
}
