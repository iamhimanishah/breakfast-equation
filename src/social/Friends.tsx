import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  acceptFriend,
  ApiError,
  cancelInvite,
  createInvite,
  faceUrl,
  getFriends,
  inviteLink,
  messageOf,
  removeFriend,
  type FriendsList,
  type Invite,
  type Person,
} from './api.ts'
import { useAuth } from './auth-context.ts'
import Head from './Head.tsx'
import { checkName } from './name.ts'

const DAY = 86_400_000
const COPY_HINT = 'Press Ctrl+C or Cmd+C to copy'

type Section = 'requests' | 'sent' | 'friends' | 'invites'
/**
 * After a stale invite action, focus goes to a heading even when the Invites section is gone.
 * After a failed reload, it goes to that message's Try again.
 */
type FocusTarget = Section | 'invites-heading' | 'reload'

const isStale = (e: unknown) => e instanceof ApiError && e.code === 'not_found'
/** For a friend or invite that changed elsewhere (declined, removed, used) since the list loaded. */
const STALE = 'That changed in the meantime. The list is up to date now.'

function expiresText(expiresAt: number, now: number): string {
  const left = expiresAt - now
  if (left < DAY) return 'Expires today'
  const days = Math.ceil(left / DAY)
  return `Expires in ${days} ${days === 1 ? 'day' : 'days'}`
}

const headOf = (p: Person) => (p.faceKey ? faceUrl(p.id, p.faceKey) : null)

/** Friends, friend requests and open invites, with the invite form. Shown at /friends. */
export default function Friends() {
  const { me, setMe } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [list, setList] = useState<FriendsList | null>(null)
  // When the list arrived, for the days left on each invite.
  const [loadedAt, setLoadedAt] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [inviting, setInviting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ where: Section; message: string } | null>(null)
  const [removing, setRemoving] = useState<Person | null>(null)
  const [dialogError, setDialogError] = useState('')
  // "Changed in the meantime", shown under the header so it outlives a section that empties.
  const [notice, setNotice] = useState('')
  // A reload that failed after an action worked: the action is done, only the list is old.
  const [reloadError, setReloadError] = useState('')
  const inviteButton = useRef<HTMLButtonElement>(null)
  const reloadButton = useRef<HTMLButtonElement>(null)
  const headings = {
    requests: useRef<HTMLHeadingElement>(null),
    sent: useRef<HTMLHeadingElement>(null),
    friends: useRef<HTMLHeadingElement>(null),
    invites: useRef<HTMLHeadingElement>(null),
  }
  // Where focus goes once the list has refreshed after an action whose button went away.
  const focusAfter = useRef<FocusTarget | null>(null)
  const wasInviting = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const removeTrigger = useRef<HTMLButtonElement | null>(null)
  const removed = useRef(false)
  const titleId = useId()

  function show(next: FriendsList) {
    setLoadedAt(Date.now())
    setList(next)
  }

  async function load() {
    setLoadError('')
    try {
      show(await getFriends())
    } catch (e) {
      setLoadError(messageOf(e))
    }
  }

  /** Reloads the list after something changed. A failure says the change worked and offers Try again. */
  async function reload() {
    try {
      show(await getFriends())
      setReloadError('')
    } catch (e) {
      focusAfter.current = 'reload'
      setReloadError(`That worked, but the list didn't refresh. ${messageOf(e)}`)
    }
  }

  useEffect(() => {
    let live = true
    getFriends().then(
      (next) => live && show(next),
      (e: unknown) => live && setLoadError(messageOf(e)),
    )
    return () => {
      live = false
    }
  }, [])

  // A notice handed over by the invite link page, said once: dropped from history so Back or a
  // reload does not say it again. Set after the region is on the page, so it is announced.
  useEffect(() => {
    const arrived = (location.state as { notice?: unknown } | null)?.notice
    if (typeof arrived !== 'string') return
    void navigate(location.pathname, { replace: true, state: null })
    queueMicrotask(() => setNotice(arrived))
  }, [location.state, location.pathname, navigate])

  // Keep the sidebar badge and the Profile count in step with the list.
  useEffect(() => {
    if (!list || !me) return
    if (me.requestCount !== list.requests.length || me.friendsCount !== list.friends.length) {
      setMe({ ...me, requestCount: list.requests.length, friendsCount: list.friends.length })
    }
  }, [list, me, setMe])

  useEffect(() => {
    const where = focusAfter.current
    if (!where || !list) return
    focusAfter.current = null
    if (where === 'reload') reloadButton.current?.focus()
    else if (where === 'requests') (headings.requests.current ?? headings.friends.current)?.focus()
    else if (where === 'sent') (headings.sent.current ?? headings.friends.current)?.focus()
    else if (where === 'invites') (headings.invites.current ?? inviteButton.current)?.focus()
    else if (where === 'invites-heading') (headings.invites.current ?? headings.friends.current)?.focus()
    else headings.friends.current?.focus()
  })

  // Closing the invite card puts focus back on the button that opened it.
  useEffect(() => {
    if (wasInviting.current && !inviting) inviteButton.current?.focus()
    wasInviting.current = inviting
  }, [inviting])

  /** Runs a row action, then reloads the list. Presses while one is running are ignored. */
  async function act(where: Section, run: () => Promise<unknown>, focusTo: Section) {
    if (busy) return
    setBusy(true)
    setError(null)
    setNotice('')
    try {
      await run()
      focusAfter.current = focusTo
      // Never throws: a failed reload after this point is shown as the list being old, not the action failing.
      await reload()
    } catch (e) {
      if (isStale(e)) {
        // The row changed elsewhere and its section may go away: show the list as it is now.
        setNotice(STALE)
        // Focus is aimed only once the new list is in hand, so it never lands on a section the
        // reload removes. If the reload fails, the always-shown Your friends heading takes it.
        const next = await getFriends().catch(() => null)
        if (next) {
          focusAfter.current = where === 'invites' ? 'invites-heading' : where
          show(next)
        } else {
          headings.friends.current?.focus()
        }
      } else {
        setError({ where, message: messageOf(e) })
      }
    } finally {
      setBusy(false)
    }
  }

  function openRemove(person: Person, event: MouseEvent<HTMLButtonElement>) {
    if (busy) return
    removeTrigger.current = event.currentTarget
    removed.current = false
    setNotice('')
    setDialogError('')
    setRemoving(person)
    dialog.current?.showModal()
  }

  async function confirmRemove() {
    if (busy || !removing) return
    setBusy(true)
    setDialogError('')
    try {
      await removeFriend(removing.id)
      removed.current = true
      // A repeat Escape can close the dialog while this runs; then no close event moves focus.
      if (dialog.current?.open) dialog.current.close()
      else headings.friends.current?.focus()
      await reload()
    } catch (e) {
      if (isStale(e)) {
        // Already not a friend: treat it as removed.
        removed.current = true
        if (dialog.current?.open) dialog.current.close()
        else headings.friends.current?.focus()
        setNotice(STALE)
        await load()
      } else {
        setDialogError(messageOf(e))
        if (dialog.current && !dialog.current.open) dialog.current.showModal()
      }
    } finally {
      setBusy(false)
    }
  }

  if (!me) return null
  const count = list?.friends.length ?? me.friendsCount
  const errorFor = (where: Section) => (
    <p className="friends-error" aria-live="polite">
      {error?.where === where ? error.message : ''}
    </p>
  )

  return (
    <>
      <div className="friends-head">
        <div>
          <h1 className="page-title" tabIndex={-1}>
            Friends
          </h1>
          <p className="page-lede friends-lede">
            {count === 1 ? '1 friend' : `${count} friends`}. Only friends can receive your recipes.
          </p>
        </div>
        <button
          ref={inviteButton}
          type="button"
          className="btn btn-primary btn-sm"
          aria-expanded={inviting}
          onClick={() => setInviting((open) => !open)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
            <path d="M12 5v14M5 12h14" />
          </svg>
          Invite a friend
        </button>
      </div>

      <p className="friends-hint friends-notice" aria-live="polite">
        {notice}
      </p>

      {list && reloadError && (
        <div className="friends-status">
          <p className="friends-error" aria-live="polite">
            {reloadError}
          </p>
          <button ref={reloadButton} type="button" className="btn btn-secondary btn-sm" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      )}

      {inviting && <InviteCard onClose={() => setInviting(false)} onMade={() => void reload()} />}

      {!list ? (
        <div className="friends-status">
          <p className={loadError ? 'friends-error' : 'page-lede'} role={loadError ? undefined : 'status'} aria-live="polite">
            {loadError || 'Loading'}
          </p>
          {loadError && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              Try again
            </button>
          )}
        </div>
      ) : (
        <>
          {list.requests.length > 0 && (
            <section aria-labelledby="friends-requests">
              <h2 ref={headings.requests} id="friends-requests" className="sec" tabIndex={-1}>
                Requests
              </h2>
              <ul className="card friends-list">
                {list.requests.map((p) => (
                  <li key={p.id} className="row">
                    <Head src={headOf(p)} size={44} />
                    <div className="row-text">
                      <div className="row-name">{p.name}</div>
                      <div className="row-sub">Wants to swap breakfast recipes</div>
                    </div>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label={`Decline ${p.name}`}
                        aria-disabled={busy || undefined}
                        onClick={() => void act('requests', () => removeFriend(p.id), 'requests')}
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        aria-label={`Accept ${p.name}`}
                        aria-disabled={busy || undefined}
                        onClick={() => void act('requests', () => acceptFriend(p.id), 'friends')}
                      >
                        Accept
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {errorFor('requests')}
            </section>
          )}

          {list.sent.length > 0 && (
            <section aria-labelledby="friends-sent">
              <h2 ref={headings.sent} id="friends-sent" className="sec" tabIndex={-1}>
                Sent
              </h2>
              <ul className="card friends-list">
                {list.sent.map((p) => (
                  <li key={p.id} className="row">
                    <Head src={headOf(p)} size={44} />
                    <div className="row-text">
                      <div className="row-name">{p.name}</div>
                      <div className="row-sub">Request sent, waiting for {p.name}</div>
                    </div>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="link-btn"
                        aria-label={`Withdraw request to ${p.name}`}
                        aria-disabled={busy || undefined}
                        onClick={() => void act('sent', () => removeFriend(p.id), 'sent')}
                      >
                        Withdraw
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {errorFor('sent')}
            </section>
          )}

          <section aria-labelledby="friends-yours">
            <h2 ref={headings.friends} id="friends-yours" className="sec" tabIndex={-1}>
              Your friends
            </h2>
            {list.friends.length > 0 ? (
              <ul className="card friends-list">
                {list.friends.map((p) => (
                  <li key={p.id} className="row">
                    <Head src={headOf(p)} size={44} />
                    <div className="row-text">
                      <div className="row-name">{p.name}</div>
                    </div>
                    <div className="row-actions">
                      <span className="pill pill-blue">Can receive recipes</span>
                      <button
                        type="button"
                        className="link-btn"
                        aria-label={`Remove ${p.name}`}
                        aria-disabled={busy || undefined}
                        onClick={(e) => openRemove(p, e)}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="card empty friends-empty">
                <p>{list.invites.length > 0 ? 'No friends yet.' : 'Invite a friend to start swapping breakfasts.'}</p>
              </div>
            )}
            {errorFor('friends')}
          </section>

          {list.invites.length > 0 && (
            <section aria-labelledby="friends-invites">
              <h2 ref={headings.invites} id="friends-invites" className="sec" tabIndex={-1}>
                Invites
              </h2>
              <ul className="card friends-list">
                {list.invites.map((i) => (
                  <li key={i.code} className="row">
                    <span className="invite-ring" aria-hidden="true">
                      {Array.from(i.name)[0]?.toUpperCase()}
                    </span>
                    <div className="row-text">
                      <div className="row-name">{i.name}</div>
                      <div className="row-sub">{expiresText(i.expiresAt, loadedAt)}</div>
                    </div>
                    <div className="row-actions">
                      <span className="pill pill-yellow">Pending invite</span>
                      <button
                        type="button"
                        className="link-btn"
                        aria-label={`Cancel invite for ${i.name}`}
                        aria-disabled={busy || undefined}
                        onClick={() => void act('invites', () => cancelInvite(i.code), 'invites')}
                      >
                        Cancel invite
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {errorFor('invites')}
            </section>
          )}
        </>
      )}

      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby={titleId}
        // Escape waits while the friend is being removed.
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
        // The Remove button goes away with the friend, so focus moves to the section heading then.
        onClose={() => (removed.current ? headings.friends.current : removeTrigger.current)?.focus()}
      >
        <h2 id={titleId}>Remove {removing?.name}?</h2>
        <p>You'll stop seeing each other's shares. They won't be told.</p>
        <p className="onboard-error" aria-live="polite">
          {dialogError}
        </p>
        {/* aria-disabled while removing, so focus stays in the dialog; the handlers ignore presses. */}
        <div className="onboard-actions">
          <button
            type="button"
            className="btn btn-secondary btn-wide"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) dialog.current?.close()
            }}
          >
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-wide" aria-disabled={busy || undefined} onClick={() => void confirmRemove()}>
            Remove
          </button>
        </div>
      </dialog>
    </>
  )
}

/** Focuses and selects all of a field. iOS Safari ignores select() on a read-only field, so the range is set too. */
function selectAll(field: HTMLInputElement | null) {
  if (!field) return
  if (document.activeElement !== field) field.focus()
  field.select()
  field.setSelectionRange(0, field.value.length)
}

/** The name form, then the new link with Copy link. */
function InviteCard({ onClose, onMade }: { onClose(): void; onMade(): void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<Invite | null>(null)
  const [copied, setCopied] = useState(false)
  const [hint, setHint] = useState('')
  const nameField = useRef<HTMLInputElement>(null)
  const linkField = useRef<HTMLInputElement>(null)
  const copyButton = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const nameId = useId()
  const messageId = useId()
  const linkId = useId()
  const { trimmed, valid, message } = checkName(name)

  useEffect(() => {
    if (made) copyButton.current?.focus()
    else nameField.current?.focus()
  }, [made])

  useEffect(() => () => clearTimeout(timer.current), [])

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      setMade(await createInvite(trimmed))
      onMade()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  async function copy(link: string) {
    try {
      // Missing outside a secure context and in some browsers; refused without permission.
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(link)
      setHint('')
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
      selectAll(linkField.current)
      setHint(COPY_HINT)
    }
  }

  if (made) {
    const link = inviteLink(made.code)
    return (
      <div className="card invite-card">
        <h2 className="invite-card-title">Invite a friend</h2>
        <div>
          <label className="lbl" htmlFor={linkId}>
            Invite link for {made.name}
          </label>
          <div className="invite-link-row">
            <input
              ref={linkField}
              id={linkId}
              className="field"
              value={link}
              readOnly
              onFocus={(e) => selectAll(e.currentTarget)}
            />
            <button ref={copyButton} type="button" className="btn btn-primary btn-sm" onClick={() => void copy(link)}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <p className="friends-hint" aria-live="polite">
            {hint || (copied ? <span className="sr-only">Link copied</span> : '')}
          </p>
        </div>
        <div className="invite-card-foot">
          <span className="invite-note">Send it to them yourself. It works once and expires in 14 days.</span>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    )
  }

  return (
    <form className="card invite-card" onSubmit={(e) => void onSubmit(e)} noValidate>
      <h2 className="invite-card-title">Invite a friend</h2>
      <div>
        <label className="lbl" htmlFor={nameId}>
          Name
        </label>
        <input
          ref={nameField}
          id={nameId}
          className="field"
          value={name}
          placeholder="Their name"
          autoComplete="off"
          aria-invalid={message ? true : undefined}
          aria-describedby={messageId}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
        <p id={messageId} className="friends-error" aria-live="polite">
          {message || error}
        </p>
      </div>
      <div className="invite-card-foot">
        <div className="invite-card-buttons">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onClose()
            }}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!valid} aria-disabled={busy || undefined}>
            Make link
          </button>
        </div>
      </div>
    </form>
  )
}
