import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, faceUrl, finishOnboarding, uploadFace } from './api.ts'
import { useAuth } from './auth-context.ts'
import FaceStep from './face/FaceStep.tsx'
import Figure from './figure/Figure.tsx'

const MAX_NAME = 40
const FALLBACK = 'Something went wrong on our side. Try again.'
const BAD_NAME = 'Use 1 to 40 characters.'

type Step = 'face' | 'saving' | 'name'

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : FALLBACK)

/** First sign-in: the face (or skip), then the name, then the Feed. Shown at /setup. */
export default function Onboarding() {
  const { me, setMe } = useAuth()
  const [step, setStep] = useState<Step>('face')
  const [face, setFace] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(() => (me?.name ?? '').trim().slice(0, MAX_NAME))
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
  const trimmed = name.trim()
  // Counted as the server counts: String.length after trimming.
  const valid = trimmed.length >= 1 && trimmed.length <= MAX_NAME
  const nameMessage = valid || name === '' ? '' : BAD_NAME

  async function save(blob: Blob) {
    setStep('saving')
    setError('')
    setBusy(true)
    try {
      setMe(await uploadFace(blob))
      setStep('name')
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  function onFace(blob: Blob | null) {
    if (!blob) {
      setFace(null)
      setStep('name')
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
            <Figure action="wave" head={head} size={380} label="You, waving" />
          </div>
          {busy && (
            <p className="onboard-status" role="status">
              Saving your face
            </p>
          )}
          <p className="onboard-error" role="alert">
            {error}
          </p>
          {!busy && error && (
            <div className="onboard-actions">
              <button type="button" className="btn btn-secondary btn-wide" onClick={() => setStep('face')}>
                Retake
              </button>
              <button type="button" className="btn btn-primary btn-wide" onClick={() => face && void save(face.blob)}>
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
        <button type="submit" className="btn btn-primary onboard-continue" disabled={!valid || busy}>
          Continue
        </button>
      </form>
    </main>
  )
}
