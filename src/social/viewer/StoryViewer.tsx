import { useEffectEvent, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { faceUrl, type Person } from '../api.ts'
import Figure from '../figure/Figure.tsx'
import Head from '../Head.tsx'
import { usePrefersReducedMotion } from '../reduced-motion.ts'
import './viewer.css'

export type StoryStep = { text: string; action: string; media?: { url: string | null; type: 'image' | 'video' } }

type Props = {
  title: string
  from: Person
  steps: StoryStep[]
  /** The sender's own look at what friends get. */
  preview?: boolean
  /** True from the last step. The caller then takes the viewer off the page. */
  onClose(finished: boolean): void
}

/** The part of the screen, from the left, where a click or tap goes back. */
const BACK = 0.35

/** A recipe played one step at a time, over the whole screen. */
export default function StoryViewer({ title, from, steps, preview = false, onClose }: Props) {
  const [at, setAt] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const countId = useId()
  const step = steps[at]
  const last = at === steps.length - 1
  const head = from.faceKey ? faceUrl(from.id, from.faceKey) : null

  // Without a `cancel` first, as browsers do on a second Escape.
  const onClosedByBrowser = useEffectEvent(() => onClose(false))
  useLayoutEffect(() => {
    const el = dialog.current!
    const opener = document.activeElement as HTMLElement | null
    // The event comes late in a browser, when the dialog may be open again (StrictMode).
    const onClosed = () => {
      if (!el.open) onClosedByBrowser()
    }
    el.showModal()
    next.current!.focus()
    el.addEventListener('close', onClosed)
    return () => {
      el.removeEventListener('close', onClosed)
      el.close()
      opener?.focus()
    }
  }, [])

  // A new step is read from its top. Focus stays where it is, unless that left with its step: the
  // video, or the last step's button.
  useLayoutEffect(() => {
    scroller.current!.scrollTop = 0
    if (!dialog.current!.contains(document.activeElement)) next.current!.focus()
  }, [at])

  const back = () => setAt((n) => Math.max(n - 1, 0))
  const forward = () => (last ? onClose(true) : setAt(at + 1))

  function onKeyDown(e: KeyboardEvent) {
    // A video's controls use the arrows, and with a modifier they are the browser's.
    if (e.target instanceof HTMLVideoElement || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    if (e.key === 'ArrowRight') forward()
    else back()
  }

  /** The content lies over the two buttons, to be able to scroll, so it does their work. A swipe is no click. */
  function onTap(e: MouseEvent) {
    if (e.target instanceof HTMLVideoElement) return
    if (e.clientX < window.innerWidth * BACK) back()
    else forward()
  }

  return (
    <dialog
      ref={dialog}
      className="story"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault()
        onClose(false)
      }}
    >
      <button type="button" className="story-zone story-zone-back" aria-label="Previous step" aria-disabled={at === 0 || undefined} onClick={back} />
      <button ref={next} type="button" className="story-zone story-zone-next" aria-label="Next step" onClick={forward} />

      <div className="story-layer">
        <div className="story-top">
          <div className="story-segs" aria-hidden="true">
            {steps.map((_, i) => (
              <div key={i} className={i <= at ? 'seg seg-on' : 'seg'} />
            ))}
          </div>
          <div className="story-who">
            <Head src={head} size={44} />
            <div className="story-names">
              <div className="story-from">{from.name}</div>
              <div id={titleId} className="story-title">
                {title}
              </div>
            </div>
            {preview && <span className="pill story-pill">Preview. Doesn't use their watch.</span>}
            <button type="button" className="icon-btn story-close" aria-label="Close recipe" onClick={() => onClose(false)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        </div>

        {/* Focusable, so that the keyboard can scroll it on a small screen. */}
        <div ref={scroller} className="story-scroll" role="group" aria-labelledby={countId} tabIndex={0} onClick={onTap}>
          <div className="story-stage">
            <div className="story-words" aria-live="polite" aria-atomic="true">
              <div id={countId} className="story-count">
                Step {at + 1} of {steps.length}
              </div>
              <h2 className="story-text">{step.text}</h2>
            </div>
            <div className="story-pictures">
              <div className="story-figure">
                <Figure action={step.action} head={head} label={`${from.name}, ${step.action}`} />
              </div>
              {step.media && <StoryMedia key={at} media={step.media} by={preview ? 'you' : from.name} />}
            </div>
          </div>
        </div>

        <div className="story-foot">
          <p className="story-hint story-hint-mouse">Click right or press → for the next step. Click left or press ← to go back.</p>
          <p className="story-hint story-hint-touch">Tap right for the next step, left to go back.</p>
          {last && (
            <button type="button" className="btn story-finish" onClick={() => onClose(true)}>
              {preview ? 'Close preview' : 'Finish recipe'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}

/** The sender's photo or video for one step. A friend's browser may not be able to show it, and a null url is a file that is gone. */
function StoryMedia({ media: { url, type }, by }: { media: NonNullable<StoryStep['media']>; by: string }) {
  const reduced = usePrefersReducedMotion()
  const [failed, setFailed] = useState(false)

  if (failed || url === null) {
    return <p className="story-media story-media-failed">{type === 'image' ? "This photo can't be shown here." : "This video can't play here."}</p>
  }
  return (
    <figure className="story-media">
      {type === 'image' ? (
        <img src={url} alt="Photo the sender added for this step" onError={() => setFailed(true)} />
      ) : (
        <video
          src={url}
          aria-label="Video the sender added for this step"
          controls
          autoPlay={!reduced}
          muted
          loop
          playsInline
          onError={() => setFailed(true)}
          // No picture: a codec this browser lacks, when it can still play the sound.
          onLoadedMetadata={(e) => {
            if (e.currentTarget.videoWidth === 0) setFailed(true)
          }}
        />
      )}
      <figcaption>Added by {by}</figcaption>
    </figure>
  )
}
