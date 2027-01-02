import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { faceUrl } from './api.ts'
import { useAuth } from './auth-context.ts'
import Head from './Head.tsx'
import { InboxContext, useInboxPoll } from './inbox/useInbox.ts'
import Mascot from './Mascot.tsx'
import Toasts from './Toast.tsx'
import { clearKept } from './inbox/kept.ts'
import { clearToasts, setToastOwner } from './toasts.ts'

// Icons from the prototype. Decorative: every nav item also has a text label.
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

/** No icon means the person's own head. */
type Item = { to: string; label: string; short?: string; icon?: ReactNode }

const ITEMS: Item[] = [
  {
    to: '/',
    label: 'Feed',
    icon: (
      <Icon>
        <path d="M4 6h16M4 12h16M4 18h10" />
      </Icon>
    ),
  },
  {
    to: '/inbox',
    label: 'Inbox',
    icon: (
      <Icon>
        <path d="M4 13l2.5-7h11L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
        <path d="M4 13h4.5l1.5 2.5h4l1.5-2.5H20" />
      </Icon>
    ),
  },
  {
    to: '/friends',
    label: 'Friends',
    icon: (
      <Icon>
        <circle cx="9" cy="9" r="3.5" />
        <path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5" />
        <circle cx="17" cy="8" r="2.5" />
        <path d="M16 13.2c2.4.1 4.2 1.7 5 4.3" />
      </Icon>
    ),
  },
  {
    to: '/send',
    label: 'Send a recipe',
    short: 'Send',
    icon: (
      <Icon>
        <path d="M21 3 10.5 13.5" />
        <path d="M21 3l-6.5 18-4-7.5L3 9.5z" />
      </Icon>
    ),
  },
  { to: '/profile', label: 'Profile' },
]

/** The sidebar (a top bar and bottom tab bar under 760 px) around the current page. */
export default function Shell() {
  const { me, signOut } = useAuth()
  const inbox = useInboxPoll(me?.id ?? '')
  const unread = inbox.unread
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const shownPath = useRef(pathname)
  // A new face has a new faceKey, so a new URL, and shows at once.
  const head = me?.faceKey ? faceUrl(me.id, me.faceKey) : null
  const requests = me?.requestCount ?? 0

  // Put the tab title back when the shell goes away (sign out).
  useEffect(() => {
    const original = document.title
    return () => {
      document.title = original
    }
  }, [])

  // Toasts are for the person signed in here: no toast outlives the shell, and none for anyone else is shown.
  const myId = me?.id ?? null
  useEffect(() => {
    clearToasts()
    setToastOwner(myId)
    return () => {
      setToastOwner(null)
      clearToasts()
      // A recipe opened as the Inbox was left is this person's only.
      clearKept()
    }
  }, [myId])

  // Name the page in the tab title. After a page change (not on the first render), move focus to
  // the new heading so keyboard and screen reader users start at the top of the page. Comparing
  // with the last shown path, not a first-render flag, keeps StrictMode's second run quiet.
  useEffect(() => {
    const label = ITEMS.find((item) => item.to === pathname)?.label
    if (label) document.title = `${label} · Breakfast Equation`
    if (shownPath.current === pathname) return
    shownPath.current = pathname
    mainRef.current?.querySelector<HTMLElement>('h1')?.focus()
  }, [pathname])

  async function onSignOut() {
    setSignOutError('')
    setSigningOut(true)
    try {
      await signOut()
    } catch (e) {
      setSignOutError(e instanceof Error ? e.message : 'Something went wrong on our side. Try again.')
      setSigningOut(false)
    }
  }

  return (
    <div className="shell">
      <aside className="shell-side">
        <div className="shell-brand">
          <Mascot size={36} />
          <span className="shell-brand-name">Breakfast Equation</span>
        </div>
        <nav aria-label="Main" className="shell-nav">
          {ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              aria-label={
                item.to === '/friends' && requests > 0
                  ? `Friends, ${requests} ${requests === 1 ? 'request' : 'requests'}`
                  : item.to === '/inbox' && unread > 0
                    ? `Inbox, ${unread} new`
                    : undefined
              }
              className={({ isActive }) => (isActive ? 'nav nav-on' : 'nav')}
            >
              <span className="nav-icon">{item.icon ?? <Head src={head} size={22} />}</span>
              {item.short ? (
                <>
                  <span className="nav-label-full">{item.label}</span>
                  <span className="nav-label-short" aria-hidden="true">
                    {item.short}
                  </span>
                </>
              ) : (
                <span>{item.label}</span>
              )}
              {item.to === '/friends' && requests > 0 && (
                <span className="badge" aria-hidden="true">
                  {requests}
                </span>
              )}
              {item.to === '/inbox' && unread > 0 && (
                <span className="badge" aria-hidden="true">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="shell-account">
          <div className="shell-me">
            <Head src={head} size={36} />
            <span className="shell-me-name">{me?.name}</span>
          </div>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onSignOut} disabled={signingOut}>
            Sign out
          </button>
          <p className="shell-error" aria-live="polite">
            {signOutError}
          </p>
        </div>
      </aside>
      <main className="shell-main" ref={mainRef}>
        <div className="column">
          <InboxContext value={inbox}>
            <Outlet />
          </InboxContext>
        </div>
      </main>
      <Toasts />
    </div>
  )
}
