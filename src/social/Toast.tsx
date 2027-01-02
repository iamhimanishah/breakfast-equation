import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router'
import Head from './Head.tsx'
import { usePrefersReducedMotion } from './reduced-motion.ts'
import { closeToast, onEvict, useToasts, type Toast as Item } from './toasts.ts'

/** How long a toast shows, not counting the time it is hovered, focused or out of sight. */
const SHOW_MS = 8_000

/** A modal dialog, such as the viewer, covers the toasts, and a hidden page shows nothing. */
const outOfSight = () => document.hidden || document.querySelector('dialog[open]') !== null

function watchSight(changed: () => void) {
  const dialogs = new MutationObserver(changed)
  dialogs.observe(document, { subtree: true, childList: true, attributeFilter: ['open'] })
  document.addEventListener('visibilitychange', changed)
  return () => {
    dialogs.disconnect()
    document.removeEventListener('visibilitychange', changed)
  }
}

function Message({ toast }: { toast: Item }) {
  if (toast.kind === 'recipe') {
    return (
      <p className="toast-text">
        <span dir="auto">{toast.name}</span> sent you <bdi dir="auto">{toast.title}</bdi>
      </p>
    )
  }
  if (toast.kind === 'ready') {
    return (
      <p className="toast-text">
        Your recipe from <span dir="auto">{toast.name}</span> is ready to watch in Inbox.
      </p>
    )
  }
  if (toast.kind === 'watched') {
    return (
      <p className="toast-text">
        Recipe watched. It's gone now.{' '}
        <span className="toast-sub">
          <bdi dir="auto">{toast.title}</bdi> from <span dir="auto">{toast.name}</span>
        </span>
      </p>
    )
  }
  const [first, ...rest] = toast.names
  if (first === undefined) return <p className="toast-text">Your recipe didn't send.</p>
  const others = rest.length === 0 ? '' : ` and ${rest.length} ${rest.length === 1 ? 'other' : 'others'}`
  return (
    <p className="toast-text">
      Your recipe to <span dir="auto">{first}</span>
      {others} didn't send.
    </p>
  )
}

/** `to`: the page a link goes to, when it was a link that closed it. */
type Close = (id: number, toast: HTMLElement | null, to?: string) => void

type OneToastProps = { toast: Item; still: boolean; unseen: boolean; onClose: Close }

function OneToast({ toast, still, unseen, onClose }: OneToastProps) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  // What is left of its time. It waits while the toast is held, and goes on from there.
  const left = useRef(SHOW_MS)
  const held = hovered || focused || unseen

  useEffect(() => {
    if (held) return
    const started = Date.now()
    const timer = setTimeout(() => closeToast(toast.id), left.current)
    return () => {
      clearTimeout(timer)
      left.current -= Date.now() - started
    }
  }, [held, toast.id])

  const close = (e: { currentTarget: HTMLElement }) => onClose(toast.id, e.currentTarget.closest('li'))
  const follow = (e: { currentTarget: HTMLElement }) => onClose(toast.id, e.currentTarget.closest('li'), link?.to)
  // "View" alone says nothing out of context, so its name says where it goes. A watched recipe is gone,
  // so its toast has nothing to go to.
  const link =
    toast.kind === 'watched' ? null : toast.kind !== 'unsent' ? { to: '/inbox', label: 'View', name: 'View in Inbox' } : { to: '/send', label: 'Try again' }

  return (
    <li
      className={still ? 'toast' : 'toast toast-in'}
      data-toast={toast.id}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false)
      }}
    >
      {(toast.kind === 'recipe' || toast.kind === 'ready') && (
        <span className="toast-head">
          <Head src={toast.face ?? null} size={40} />
          <span className="toast-dot" />
        </span>
      )}
      <Message toast={toast} />
      {link && (
        <Link to={link.to} className="btn btn-primary btn-sm" aria-label={link.name} onClick={follow}>
          {link.label}
        </Link>
      )}
      <button type="button" className="icon-btn toast-close" aria-label="Close" onClick={close}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" focusable="false">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </li>
  )
}

/** The toasts, rendered once in the shell. The polite live region stays in the page while empty, so each new one is read. */
export default function Toasts() {
  const toasts = useToasts()
  const still = usePrefersReducedMotion()
  const unseen = useSyncExternalStore(watchSight, outOfSight)
  // What had focus before it came into the toasts, to go back to.
  const cameFrom = useRef<Element | null>(null)
  const { pathname } = useLocation()

  /**
   * Focus was in a toast that is going: it goes to another toast's close button, else back to where it came from,
   * else to the page's heading. After the close and any page change have been drawn, so it is not left on the body.
   */
  function refocusSoon() {
    setTimeout(() => {
      const next = document.querySelector<HTMLElement>('.toasts .toast-close')
      const back = cameFrom.current instanceof HTMLElement && cameFrom.current.isConnected ? cameFrom.current : null
      const heading = document.querySelector<HTMLElement>('main h1')
      const target = next ?? back ?? heading
      target?.focus()
    })
  }

  /**
   * Closed by hand. A link that changes page leaves focus to the Shell, which puts it on the new page's heading.
   * The 8 s timer closes a toast only while focus is not in it, so it never moves focus.
   */
  const closeByHand: Close = (id, toast, to) => {
    const hadFocus = toast?.contains(document.activeElement) ?? false
    closeToast(id)
    if (hadFocus && (to === undefined || to === pathname)) refocusSoon()
  }

  // Pushed out by the cap of 3: told while the toast is still in the page, so it can be seen whether focus is in it.
  const onEvicted = useEffectEvent((ids: number[]) => {
    const going = ids.map((id) => document.querySelector(`.toasts [data-toast="${id}"]`))
    if (going.some((li) => li?.contains(document.activeElement))) refocusSoon()
  })
  useEffect(() => onEvict((ids) => onEvicted(ids)), [])

  return (
    <div
      className="toasts"
      aria-live="polite"
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) cameFrom.current = e.relatedTarget
      }}
    >
      <ul className="toast-list">
        {toasts.map((toast) => (
          <OneToast key={toast.id} toast={toast} still={still} unseen={unseen} onClose={closeByHand} />
        ))}
      </ul>
    </div>
  )
}
