import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import Figure from '../figure/Figure.tsx'
import Camera from './Camera.tsx'
import { centerCrop, clampCrop, defaultVideoCrop, type Crop } from './crop.ts'
import { decodePhoto, encodeHead, locateHead } from './encode.ts'
import UploadCrop from './UploadCrop.tsx'

const BAD_PHOTO = "That file isn't a photo we can use. Try a JPEG or PNG photo."
const SNAP_FAILED = 'Something went wrong taking the photo. Try again.'

type View =
  | { kind: 'camera' }
  | { kind: 'working' }
  | { kind: 'crop'; photo: HTMLCanvasElement; crop: Crop }
  | { kind: 'preview'; blob: Blob; url: string }

type Props = {
  /** The new head, or null for the blueberry head. */
  onDone(blob: Blob | null): void
  skippable: boolean
  /** The confirm button on the preview, such as "Looks good". */
  doneLabel: string
}

/** Snap a face with the camera, or upload and crop a photo, then preview it on the waving figure. */
export default function FaceStep({ onDone, skippable, doneLabel }: Props) {
  const [view, setView] = useState<View>({ kind: 'camera' })
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  const previewUrl = view.kind === 'preview' ? view.url : null

  // Focus the heading when the view changes, so a screen reader hears the new step.
  useEffect(() => {
    if (first.current) first.current = false
    else heading.current?.focus()
  }, [view.kind])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  async function toPreview(src: HTMLCanvasElement, crop: Crop, failure: string) {
    try {
      const blob = await encodeHead(src, clampCrop(crop, src.width, src.height))
      setView({ kind: 'preview', blob, url: URL.createObjectURL(blob) })
    } catch {
      setError(failure)
      setView({ kind: 'camera' })
    }
  }

  async function onSnap(frame: HTMLCanvasElement) {
    setError('')
    setView({ kind: 'working' })
    await toPreview(frame, await locateHead(frame, defaultVideoCrop(frame.width, frame.height)), SNAP_FAILED)
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0]
    e.target.value = ''
    if (!chosen) return
    setError('')
    // Leaving the camera view stops the camera.
    setView({ kind: 'working' })
    try {
      const photo = await decodePhoto(chosen)
      const crop = await locateHead(photo, centerCrop(photo.width, photo.height))
      setView({ kind: 'crop', photo, crop: clampCrop(crop, photo.width, photo.height) })
    } catch {
      setError(BAD_PHOTO)
      setView({ kind: 'camera' })
    }
  }

  const upload = (
    <button type="button" className="btn btn-secondary btn-upload" onClick={() => file.current?.click()}>
      Upload a photo instead
    </button>
  )
  const preview = view.kind === 'preview'

  return (
    <div className="onboard">
      <div className="onboard-head">
        <h1 ref={heading} className="onboard-title" tabIndex={-1}>
          {preview ? 'Looking good?' : 'Fit your head in the circle'}
        </h1>
        <p className="onboard-lede">
          {preview
            ? 'This little chef acts out every recipe you send.'
            : 'Your face becomes the head of your little recipe chef.'}
        </p>
      </div>
      <p className="onboard-error" role="alert">
        {error}
      </p>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void onFile(e)} />

      {view.kind === 'camera' && <Camera onSnap={(frame) => void onSnap(frame)} upload={upload} />}
      {view.kind === 'working' && (
        <p className="onboard-status" role="status">
          Getting your photo ready
        </p>
      )}
      {view.kind === 'crop' && (
        <UploadCrop
          image={view.photo}
          width={view.photo.width}
          height={view.photo.height}
          initial={view.crop}
          onDone={(crop) => {
            setView({ kind: 'working' })
            void toPreview(view.photo, crop, BAD_PHOTO)
          }}
          onCancel={() => setView({ kind: 'camera' })}
        />
      )}
      {view.kind === 'preview' && (
        <>
          <div className="card onboard-figure">
            <Figure action="wave" head={view.url} size={380} label="You, waving" className="fig-fit" />
          </div>
          <div className="onboard-actions">
            <button type="button" className="btn btn-secondary btn-wide" onClick={() => setView({ kind: 'camera' })}>
              Retake
            </button>
            <button type="button" className="btn btn-primary btn-wide" onClick={() => onDone(view.blob)}>
              {doneLabel}
            </button>
          </div>
        </>
      )}

      {skippable && !preview && (
        <button type="button" className="link-btn onboard-skip" onClick={() => onDone(null)}>
          Skip for now
        </button>
      )}
    </div>
  )
}
