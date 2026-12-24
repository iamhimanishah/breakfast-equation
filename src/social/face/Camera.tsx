import { useEffect, useRef, useState, type ReactNode } from 'react'

const BLOCKED = 'Camera access was blocked.'
const MISSING = 'No camera was found.'
const IN_USE = 'Your camera is being used by another app.'
const CONSTRAINTS: MediaStreamConstraints = {
  video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
  audio: false,
}
// Errors that mean there is no usable camera, rather than a refusal.
const NO_DEVICE = new Set(['NotFoundError', 'OverconstrainedError'])

function messageFor(name: unknown): string {
  if (name === 'NotReadableError') return IN_USE
  return typeof name === 'string' && NO_DEVICE.has(name) ? MISSING : BLOCKED
}

const stopAll = (stream: MediaStream) => stream.getTracks().forEach((t) => t.stop())

// Missing on plain http pages other than localhost, and in some embedded browsers.
const hasCamera = () => typeof navigator.mediaDevices?.getUserMedia === 'function'

type Props = {
  /** Gets the frame, mirrored as shown. The camera is already stopped. */
  onSnap(frame: HTMLCanvasElement): void
  /** The upload button, shown beside Snap, or in the message when there is no camera. */
  upload: ReactNode
}

/** The live, mirrored camera with the oval guide and Snap. Stops every track when it unmounts. */
export default function Camera({ onSnap, upload }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [error, setError] = useState(() => (hasCamera() ? '' : MISSING))
  const [live, setLive] = useState(false)

  useEffect(() => {
    if (!hasCamera()) return
    let mounted = true
    navigator.mediaDevices.getUserMedia(CONSTRAINTS).then(
      (s) => {
        if (!mounted) return stopAll(s)
        stream.current = s
        // Snap waits for loadedmetadata, when the video has a frame and a size.
        if (video.current) video.current.srcObject = s
      },
      (e: { name?: unknown } | null) => {
        // A DOMException, which is not always an Error subclass.
        if (mounted) setError(messageFor(e?.name))
      },
    )
    return () => {
      mounted = false
      if (stream.current) stopAll(stream.current)
      stream.current = null
    }
  }, [])

  function snap() {
    const v = video.current
    if (!v?.videoWidth) return
    const frame = document.createElement('canvas')
    frame.width = v.videoWidth
    frame.height = v.videoHeight
    const ctx = frame.getContext('2d')
    if (!ctx) return
    ctx.translate(frame.width, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(v, 0, 0, frame.width, frame.height)
    if (stream.current) stopAll(stream.current)
    stream.current = null
    onSnap(frame)
  }

  return (
    <>
      <div className="cam-stage">
        <video
          ref={video}
          className="cam-video"
          autoPlay
          muted
          playsInline
          aria-hidden="true"
          onLoadedMetadata={() => setLive(true)}
        />
        <div className="cam-oval" role="img" aria-label="Camera preview" aria-hidden={error ? true : undefined} />
        {!error && !live && (
          <p className="cam-status" role="status">
            Starting your camera
          </p>
        )}
        {error && (
          <div className="cam-denied">
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#B5D4F4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 7h2l1.5-2h7L17 7h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
              <circle cx="12" cy="13" r="3.25" />
              <path d="M3 3l18 18" />
            </svg>
            <p className="cam-denied-title" role="alert">
              {error}
            </p>
            <p className="cam-denied-text">You can upload a photo of your face instead.</p>
            {upload}
          </div>
        )}
      </div>
      {!error && (
        <div className="onboard-actions">
          {upload}
          <button type="button" className="btn btn-primary btn-snap" disabled={!live} onClick={snap}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 7h2l1.5-2h7L17 7h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
              <circle cx="12" cy="13" r="3.25" />
            </svg>
            Snap
          </button>
        </div>
      )}
    </>
  )
}
