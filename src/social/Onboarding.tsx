import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { faceUrl, finishOnboarding, messageOf, removeFace, uploadFace } from './api.ts'
import { useAuth } from './auth-context.ts'
import FaceStep from './face/FaceStep.tsx'
import Figure from './figure/Figure.tsx'
import { checkName, MAX_NAME } from './name.ts'

type Step = 'face' | 'saving' | 'name'

/** The name cut to 40, without a lone high surrogate (half an emoji) at the end. */
function cutName(name: string): string {
  const cut = name.trim().slice(0, MAX_NAME)
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut
}

/** First sign-in: the face (or skip), then the name, then the Feed. Shown at /setup. */
export default function Onboarding() {
  const { me, setMe } = useAuth()
  const [step, setStep] = useState<Step>('face')
  const [face, setFace] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Set after a failed upload, so Retake and Try again stay put (and keep focus) while it retries.
  const [failed, setFailed] = useState(false)
  const [name, setName] = useState(() => cutName(me?.name ?? ''))
  const heading = useRef<HTMLHeadingElement>(null)
  const nameId = useId()
  const nameHintId = useId()
  const faceUrlNow = face?.url ?? null

  useEffect(() => {
    document.title = 'Set up your chef · Breakfast Equation'
  }, [])

  useEffect(() => {
    if (step !== 'face') heading.current?.focus()
  }, [step])

  useEffect(() => {
    return () => {
      if (faceUrlNow) URL.revokeObjectURL(faceUrlNow)
    }
  }, [faceUrlNow])

  if (!me) return null

  // The head on the waving figure: the face just taken, else the stored one, else the blueberry.
  const head = face?.url ?? (me.faceKey ? faceUrl(me.id, me.faceKey) : null)
  const { trimmed, valid, message: nameMessage } = checkName(name)

  async function save(blob: Blob) {
    if (busy) return
    setStep('saving')
    setError('')
    setBusy(true)
    try {
      setMe(await uploadFace(blob))
      setFailed(false)
      setStep('name')
    } catch (e) {
      setError(messageOf(e))
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  // Skip means the blueberry head, so a face saved before a reload is removed.
  async function skip() {
    // An upload error from before a Retake belongs to the face step, not the name step.
    setError('')
    setFace(null)
    setStep('name')
    if (!me?.faceKey) return
    setBusy(true)
    try {
      setMe(await removeFace())
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  function onFace(blob: Blob | null) {
    if (!blob) {
      void skip()
      return
    }
    setFace({ blob, url: URL.createObjectURL(blob) })
    void save(blob)
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      // Once onboarded, the routes swap and /setup goes to the Feed.
      setMe(await finishOnboarding(trimmed))
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  if (step === 'face') {
    return (
      <main className="onboard-page">
        <FaceStep onDone={onFace} skippable doneLabel="Looks good" />
      </main>
    )
  }

  if (step === 'saving') {
    return (
      <main className="onboard-page">
        <div className="onboard">
          <h1 ref={heading} className="onboard-title" tabIndex={-1}>
            Looking good?
          </h1>
          <div className="card onboard-figure">
            <Figure action="wave" head={head} size={380} label="You, waving" className="fig-fit" />
          </div>
          {busy && (
            <p className="onboard-status" role="status">
              Saving your face
            </p>
          )}
          <p className="onboard-error" role="alert">
            {error}
          </p>
          {failed && (
            <div className="onboard-actions">
              <button
                type="button"
                className="btn btn-secondary btn-wide"
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (busy) return
                  setFailed(false)
                  setStep('face')
                }}
              >
                Retake
              </button>
              <button
                type="button"
                className="btn btn-primary btn-wide"
                aria-disabled={busy || undefined}
                onClick={() => face && void save(face.blob)}
              >
                Try again
              </button>
            </div>
          )}
        </div>
      </main>
    )
  }

  return (
    <main className="onboard-page">
      <form className="card onboard-name" onSubmit={(e) => void onSubmit(e)} noValidate>
        <Figure action="wave" head={head} size={180} label="You, waving" />
        <h1 ref={heading} className="onboard-name-title" tabIndex={-1}>
          <label htmlFor={nameId}>What should friends call you?</label>
        </h1>
        <div className="onboard-field">
          <input
            id={nameId}
            className="field"
            value={name}
            autoComplete="nickname"
            aria-invalid={nameMessage ? true : undefined}
            aria-describedby={nameHintId}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
          />
          <p id={nameHintId} className="onboard-error" aria-live="polite">
            {nameMessage || error}
          </p>
        </div>
        {/* aria-disabled while busy, so focus stays on the button; onSubmit ignores the press. */}
        <button type="submit" className="btn btn-primary onboard-continue" disabled={!valid} aria-disabled={busy || undefined}>
          Continue
        </button>
      </form>
    </main>
  )
}
