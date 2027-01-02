import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import Head from './Head.tsx'
import { usePrefersReducedMotion } from './reduced-motion.ts'
import { closeToast, useToasts, type Toast as Item } from './toasts.ts'

/** How long a toast shows, not counting the time it is hovered or focused. */
const SHOW_MS = 8_000

function Message({ toast }: { toast: Item }) {
  if (toast.kind === 'recipe') {
    return (
      <p className="toast-text">
        <span dir="auto">{toast.name}</span> sent you <bdi dir="auto">{toast.title}</bdi>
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

function OneToast({ toast, still }: { toast: Item; still: boolean }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  // What is left of its time. It waits while the toast is held, and goes on from there.
  const left = useRef(SHOW_MS)
  const held = hovered || focused

  useEffect(() => {
    if (held) return
    const started = Date.now()
    const timer = setTimeout(() => closeToast(toast.id), left.current)
    return () => {
      clearTimeout(timer)
      left.current -= Date.now() - started
    }
  }, [held, toast.id])

  const close = () => closeToast(toast.id)
  // "View" alone says nothing out of context, so its name says where it goes.
  const link = toast.kind === 'recipe' ? { to: '/inbox', label: 'View', name: 'View in Inbox' } : { to: '/send', label: 'Try again' }

  return (
    <li
      className={still ? 'toast' : 'toast toast-in'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false)
      }}
    >
      {toast.kind === 'recipe' && (
        <span className="toast-head">
          <Head src={toast.face ?? null} size={40} />
          <span className="toast-dot" />
        </span>
      )}
      <Message toast={toast} />
      <Link to={link.to} className="btn btn-primary btn-sm" aria-label={link.name} onClick={close}>
        {link.label}
      </Link>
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
  return (
    <div className="toasts" aria-live="polite">
      <ul className="toast-list">
        {toasts.map((toast) => (
          <OneToast key={toast.id} toast={toast} still={still} />
        ))}
      </ul>
    </div>
  )
}
