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
  // The step whose photo or video failed to load. A step left and come back to tries again.
  const [failedAt, setFailedAt] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const countId = useId()
  const textId = useId()
  // Set once onClose has been called, so that nothing calls it again.
  const closed = useRef(false)
  const step = steps[at]
  const last = at === steps.length - 1
  const head = from.faceKey ? faceUrl(from.id, from.faceKey) : null
  const failed = step.media !== undefined && (step.media.url === null || failedAt === at)

  function close(finished: boolean) {
    if (closed.current) return
    closed.current = true
    onClose(finished)
  }

  // Without a `cancel` first, as browsers do on a second Escape.
  const onClosedByBrowser = useEffectEvent(() => close(false))
  useLayoutEffect(() => {
    const el = dialog.current!
    closed.current = false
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
      closed.current = true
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

  const go = (n: number) => {
    setAt(n)
    setFailedAt(null)
  }
  // On step 1 nothing happens, so a file that failed there stays failed.
  const back = () => {
    if (at > 0) go(at - 1)
  }
  // Past the last step nothing happens: only its button finishes (Himani, 2026-12-30).
  const forward = () => {
    if (!last) go(at + 1)
  }

  /** The step's file can't be shown. If the video had focus, it would be lost with it. */
  function onMediaFailed(hadFocus: boolean) {
    if (hadFocus) next.current!.focus()
    setFailedAt(at)
  }

  function onKeyDown(e: KeyboardEvent) {
    // A held key would run through the steps.
    if (e.repeat) return
    // A video's controls use the arrows, and with a modifier they are the browser's.
    if (e.target instanceof HTMLVideoElement || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    if (e.key === 'ArrowRight') forward()
    else back()
  }

  /**
   * The content lies over the two buttons, to be able to scroll, so it does their work. A swipe is no click.
   * A tap on the video, or anywhere in its box, is left to the video's own controls. A screen reader's click has no detail
   * or sits at x = 0, so it never goes back; the Previous step button does that.
   */
  function onTap(e: MouseEvent) {
    if (e.target instanceof HTMLVideoElement) return
    const box = scroller.current!.querySelector('video')?.getBoundingClientRect()
    if (box && box.width > 0 && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) return
    const pointer = e.detail > 0 && e.clientX > 0
    if (pointer && e.clientX < window.innerWidth * BACK) back()
    else forward()
  }

  return (
    <dialog
      ref={dialog}
      className="story"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault()
        close(false)
      }}
    >
      <button type="button" className="story-zone story-zone-back" aria-label="Previous step" aria-disabled={at === 0 || undefined} onClick={back} />
      <button ref={next} type="button" className="story-zone story-zone-next" aria-label="Next step" aria-disabled={last || undefined} onClick={forward} />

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
              {/* The direction goes on the words only: on these wide blocks, right-to-left ones would
                  leave the head for the far end of the header. */}
              <div className="story-from">
                <bdi dir="auto">{from.name}</bdi>
              </div>
              <div id={titleId} className="story-title">
                <bdi dir="auto">{title}</bdi>
              </div>
            </div>
            {preview && <span className="pill story-pill">Preview. Doesn't use their watch.</span>}
            <button type="button" className="icon-btn story-close" aria-label="Close recipe" onClick={() => close(false)}>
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
              <h2 id={textId} className="story-text" dir="auto">
                {step.text}
              </h2>
              {failed && <p className="sr-only">{cantShow(step.media!.type)}</p>}
            </div>
            <div className="story-pictures">
              <div className="story-figure">
                <Figure action={step.action} head={head} label={`${from.name}, ${step.action}`} />
              </div>
              {step.media && <StoryMedia key={at} media={step.media} failed={failed} onFailed={onMediaFailed} by={preview ? 'you' : from.name} />}
            </div>
          </div>
        </div>

        <div className="story-foot">
          {/* Past the last step only its button finishes, so its hint is only how to go back. A one-step
              recipe has nowhere to go, so it has no hint (Himani, 2027-01-01). */}
          {steps.length > 1 && (
            <>
              <p className="story-hint story-hint-mouse">{last ? 'Click left or press ← to go back.' : 'Click right or press → for the next step. Click left or press ← to go back.'}</p>
              <p className="story-hint story-hint-touch">{last ? 'Tap left to go back.' : 'Tap right for the next step, left to go back.'}</p>
            </>
          )}
          {last && (
            <button type="button" className="btn story-finish" onClick={() => close(true)}>
              {preview ? 'Close preview' : 'Finish recipe'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}

const cantShow = (type: 'image' | 'video') => (type === 'image' ? "This photo can't be shown." : "This video can't be shown.")

type MediaProps = {
  media: NonNullable<StoryStep['media']>
  /** A friend's browser may not be able to show it, and a null url is a file that is gone. */
  failed: boolean
  onFailed(hadFocus: boolean): void
  by: string
}

/** The sender's photo or video for one step. */
function StoryMedia({ media: { url, type }, failed, onFailed, by }: MediaProps) {
  const reduced = usePrefersReducedMotion()
  const fail = (el: HTMLElement) => onFailed(el.contains(document.activeElement))

  // Screen readers hear this in the step's live region.
  if (failed || url === null) {
    return (
      <p className="story-media story-media-failed" aria-hidden="true">
        {cantShow(type)}
      </p>
    )
  }
  return (
    <figure className="story-media">
      {type === 'image' ? (
        <img src={url} alt="Photo the sender added for this step" onError={(e) => fail(e.currentTarget)} />
      ) : (
        <video
          src={url}
          aria-label="Video the sender added for this step"
          controls
          controlsList="nodownload"
          disablePictureInPicture
          autoPlay={!reduced}
          muted
          loop
          playsInline
          onError={(e) => fail(e.currentTarget)}
          // No picture: a codec this browser lacks, when it can still play the sound.
          onLoadedMetadata={(e) => {
            if (e.currentTarget.videoWidth === 0) fail(e.currentTarget)
          }}
        />
      )}
      <figcaption>
        Added by <bdi>{by}</bdi>
      </figcaption>
    </figure>
  )
}
