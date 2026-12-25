import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { faceUrl, getFriends, messageOf, type Person } from '../api.ts'
import Head from '../Head.tsx'
import type { Draft, DraftChange } from './useDraft.ts'
import type { SendFailure } from './useSend.ts'

/** What the Worker takes for one send. */
const MAX_RECIPIENTS = 50

type Props = {
  draft: Draft
  update(change: DraftChange): void
  sending: boolean
  failure: SendFailure | null
  onSend(recipientIds: string[]): void
}

/** Stage 4: the friends who get it, and Send. */
export default function FriendsStage({ draft, update, sending, failure, onSend }: Props) {
  // null until they have loaded.
  const [friends, setFriends] = useState<Person[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const whyId = useId()
  const picked = (friends ?? []).filter((f) => draft.recipients.includes(f.id))
  const allPicked = picked.length === friends?.length
  const tooMany = picked.length > MAX_RECIPIENTS
  const blocked = sending || picked.length === 0 || tooMany

  function load() {
    getFriends().then(
      (list) => {
        setFriends(list.friends)
        // Someone picked may be gone. The send id stays: under a new one, a retry could reach the others twice.
        update((now) => ({ recipients: now.recipients.filter((id) => list.friends.some((f) => f.id === id)), sendId: now.sendId }))
      },
      (e: unknown) => setLoadError(messageOf(e)),
    )
  }

  const reload = useEffectEvent(load)
  useEffect(() => reload(), [])
  // The Worker refused someone who is no longer a friend, so the list is old.
  useEffect(() => {
    if (failure?.badRecipients) reload()
  }, [failure])

  // Nothing changes while it is sent: the draft is cleared after that, and the change would go with it.
  function toggle({ id }: Person) {
    if (sending) return
    update((now) => ({ recipients: now.recipients.includes(id) ? now.recipients.filter((other) => other !== id) : [...now.recipients, id] }))
  }

  return (
    <div className="card send-card">
      <h2 ref={heading} id={headingId} className="send-heading" tabIndex={-1}>
        Who gets {draft.title}?
      </h2>
      {friends?.length === 0 ? (
        <div className="empty">
          <p>You need a friend first.</p>
          <Link to="/friends" className="btn btn-primary">
            Go to Friends
          </Link>
        </div>
      ) : (
        <div className="chips-head">
          <p className="send-hint">Pick one or more friends. Each of them can watch it once.</p>
          {friends && friends.length > 1 && (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              aria-disabled={sending || undefined}
              onClick={() => {
                if (!sending) update({ recipients: allPicked ? [] : friends.map((f) => f.id) })
              }}
            >
              {allPicked ? 'Clear all' : 'Select all'}
            </button>
          )}
        </div>
      )}
      {!friends && (
        <div className="friends-status">
          <p className={loadError ? 'friends-error' : 'send-hint'} role={loadError ? undefined : 'status'} aria-live="polite">
            {loadError || 'Loading your friends'}
          </p>
          {loadError && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                // This button goes away.
                heading.current?.focus()
                setLoadError('')
                load()
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
      {friends && friends.length > 0 && (
        <div className="chips" role="group" aria-labelledby={headingId}>
          {friends.map((f) => {
            const on = draft.recipients.includes(f.id)
            return (
              <button
                key={f.id}
                type="button"
                className={on ? 'chip chip-on' : 'chip'}
                aria-pressed={on}
                aria-disabled={sending || undefined}
                onClick={() => toggle(f)}
              >
                <Head src={f.faceKey ? faceUrl(f.id, f.faceKey) : null} size={40} />
                <span className="chip-name">{f.name}</span>
                <span className="check">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
              </button>
            )
          })}
        </div>
      )}
      <p className="friends-error" aria-live="polite">
        {failure?.message}
      </p>
      <div className="send-actions">
        <button
          type="button"
          className="btn btn-secondary"
          aria-disabled={sending || undefined}
          onClick={() => {
            if (!sending) update({ stage: 3 })
          }}
        >
          Back
        </button>
        <p id={whyId} className="send-why" aria-live="polite">
          {tooMany && `You can send to ${MAX_RECIPIENTS} friends at a time.`}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          aria-disabled={blocked || undefined}
          aria-describedby={whyId}
          onClick={() => {
            if (!blocked) onSend(picked.map((f) => f.id))
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M21 3 10.5 13.5" />
            <path d="M21 3l-6.5 18-4-7.5L3 9.5z" />
          </svg>
          {sending ? 'Sending' : picked.length > 1 ? `Send to ${picked.length} friends` : 'Send'}
        </button>
      </div>
    </div>
  )
}
