import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { faceUrl, messageOf, removeFace, setName, uploadFace, type Me } from './api.ts'
import { useAuth } from './auth-context.ts'
import FaceStep from './face/FaceStep.tsx'
import Figure from './figure/Figure.tsx'
import { checkName } from './name.ts'

// Feed, Inbox, Friends and Send are empty states until S4 to S6 fill them.

function Page({ title, lede, children }: { title: string; lede: ReactNode; children: ReactNode }) {
  return (
    <>
      <h1 className="page-title" tabIndex={-1}>{title}</h1>
      <p className="page-lede">{lede}</p>
      {children}
    </>
  )
}

export function Feed() {
  return (
    <Page title="Feed" lede="What your friends cooked and shared. Just titles. The recipes stay a surprise.">
      <div className="card empty">
        <p>Nothing here yet. When friends share recipes, they show up here.</p>
      </div>
    </Page>
  )
}

export function Inbox() {
  return (
    <Page title="Inbox" lede="Each recipe plays once. Then it's gone.">
      <div className="card empty">
        <h2 className="empty-title">All caught up</h2>
        <p>No recipes waiting.</p>
      </div>
    </Page>
  )
}

export function Friends() {
  return (
    <Page title="Friends" lede="0 friends. Only friends can receive your recipes.">
      <div className="card empty">
        <p>Invite a friend to start swapping breakfasts.</p>
      </div>
    </Page>
  )
}

export function Send() {
  return (
    <Page title="Send a recipe" lede="Your chef acts out each step. Friends get one watch.">
      <div className="card empty">
        <p>Coming soon.</p>
      </div>
    </Page>
  )
}

export function Profile() {
  const { me } = useAuth()
  const [retaking, setRetaking] = useState(false)
  const retakeButton = useRef<HTMLButtonElement>(null)
  const wasRetaking = useRef(false)

  // Coming back from the face step, focus returns to the button that opened it.
  useEffect(() => {
    if (wasRetaking.current && !retaking) retakeButton.current?.focus()
    wasRetaking.current = retaking
  }, [retaking])

  if (!me) return null
  if (retaking) return <Retake onClose={() => setRetaking(false)} />

  return (
    <Page title="Profile" lede="This is the chef your friends see in every recipe you send.">
      <div className="card profile">
        <Figure
          action="wave"
          head={me.faceKey ? faceUrl(me.id, me.faceKey) : null}
          size={280}
          label={`${me.name} waving`}
          className="fig-fit"
        />
        <ProfileName me={me} />
        <p className="profile-friends">{me.friendsCount === 1 ? '1 friend' : `${me.friendsCount} friends`}</p>
        <div className="profile-actions">
          <button ref={retakeButton} type="button" className="btn btn-secondary" onClick={() => setRetaking(true)}>
            Retake my face
          </button>
          <BlueberryChoice hasFace={me.faceKey !== null} fallbackFocus={retakeButton} />
        </div>
      </div>
    </Page>
  )
}

/** The name with Edit, or the field with Save and Cancel. */
function ProfileName({ me }: { me: Me }) {
  const { setMe } = useAuth()
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  const inputId = useId()
  const messageId = useId()
  const editing = draft !== null

  useEffect(() => {
    if (editing) input.current?.focus()
    else if (wasEditing.current) editButton.current?.focus()
    wasEditing.current = editing
  }, [editing])

  if (draft === null) {
    return (
      <div className="profile-name-row">
        <p className="profile-name">{me.name}</p>
        <button
          ref={editButton}
          type="button"
          className="link-btn"
          aria-label="Edit name"
          onClick={() => {
            setError('')
            setDraft(me.name)
          }}
        >
          Edit
        </button>
      </div>
    )
  }

  const { trimmed, valid, message } = checkName(draft)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      setMe(await setName(trimmed))
      setDraft(null)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="profile-edit" onSubmit={(e) => void onSubmit(e)} noValidate>
      <label className="lbl" htmlFor={inputId}>
        Your name
      </label>
      <input
        ref={input}
        id={inputId}
        className="field"
        value={draft}
        autoComplete="nickname"
        aria-invalid={message ? true : undefined}
        aria-describedby={messageId}
        onChange={(e) => {
          setDraft(e.target.value)
          setError('')
        }}
      />
      <p id={messageId} className="onboard-error" aria-live="polite">
        {message || error}
      </p>
      <div className="onboard-actions">
        <button type="button" className="btn btn-secondary btn-wide" onClick={() => setDraft(null)} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-wide" disabled={!valid || busy}>
          Save
        </button>
      </div>
    </form>
  )
}

/** The face step in place of the Profile view, then the upload. */
function Retake({ onClose }: { onClose(): void }) {
  const { setMe } = useAuth()
  const [face, setFace] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const faceUrlNow = face?.url ?? null
  const picked = face !== null

  // Focus the new heading, on opening and when the face step gives way to saving.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('h1')?.focus()
  }, [picked])

  useEffect(() => {
    return () => {
      if (faceUrlNow) URL.revokeObjectURL(faceUrlNow)
    }
  }, [faceUrlNow])

  async function save(blob: Blob) {
    setBusy(true)
    setError('')
    try {
      setMe(await uploadFace(blob))
      onClose()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }

  function onFace(blob: Blob | null) {
    // Never null here: the step is not skippable.
    if (!blob) return
    setFace({ blob, url: URL.createObjectURL(blob) })
    void save(blob)
  }

  return (
    <div ref={root} className="profile-retake">
      {face ? (
        <>
          <h1 className="page-title" tabIndex={-1}>
            Looking good?
          </h1>
          <div className="card profile">
            <Figure action="wave" head={face.url} size={280} label="You, waving" className="fig-fit" />
          </div>
          {busy && (
            <p className="onboard-status" role="status">
              Saving your face
            </p>
          )}
          <p className="onboard-error" role="alert">
            {error}
          </p>
          {!busy && (
            <div className="onboard-actions">
              <button type="button" className="btn btn-secondary btn-wide" onClick={() => setFace(null)}>
                Retake
              </button>
              <button type="button" className="btn btn-primary btn-wide" onClick={() => void save(face.blob)}>
                Try again
              </button>
            </div>
          )}
        </>
      ) : (
        <FaceStep onDone={onFace} skippable={false} doneLabel="Use this face" />
      )}
      {!busy && (
        <button type="button" className="link-btn" onClick={onClose}>
          Cancel
        </button>
      )}
    </div>
  )
}

/** "Use the blueberry head", confirmed in a dialog, then the face is removed. */
function BlueberryChoice({ hasFace, fallbackFocus }: { hasFace: boolean; fallbackFocus: { current: HTMLElement | null } }) {
  const { setMe } = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const removed = useRef(false)
  const titleId = useId()

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      const next = await removeFace()
      removed.current = true
      dialog.current?.close()
      setMe(next)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {hasFace && (
        <button
          ref={trigger}
          type="button"
          className="link-btn"
          onClick={() => {
            setError('')
            removed.current = false
            dialog.current?.showModal()
          }}
        >
          Use the blueberry head
        </button>
      )}
      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby={titleId}
        // Escape waits while the face is being removed.
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
        // The trigger goes away with the face, so focus moves to its neighbor then.
        onClose={() => (removed.current ? fallbackFocus : trigger).current?.focus()}
      >
        <h2 id={titleId}>Use the blueberry head?</h2>
        <p>Your face photo is removed. You can take a new one at any time.</p>
        <p className="onboard-error" role="alert">
          {error}
        </p>
        <div className="onboard-actions">
          <button type="button" className="btn btn-secondary btn-wide" onClick={() => dialog.current?.close()} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-wide" onClick={() => void confirm()} disabled={busy}>
            Confirm
          </button>
        </div>
      </dialog>
    </>
  )
}
