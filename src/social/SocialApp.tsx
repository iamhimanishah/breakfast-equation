import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router'
import './fonts.ts'
import './theme.css'
import { ApiError, messageOf, openInvite, type InviteUse } from './api.ts'
import { useAuth } from './auth-context.ts'
import { AuthProvider } from './auth.tsx'
import { peekInvite, rememberInvite, takeInvite, wasSent } from './invite.ts'
import Onboarding from './Onboarding.tsx'
import Feed from './Feed.tsx'
import Friends from './Friends.tsx'
import Inbox from './inbox/Inbox.tsx'
import { Profile } from './pages.tsx'
import Send from './send/Send.tsx'
import { StepMediaProvider } from './send/step-media.tsx'
import Shell from './Shell.tsx'
import Welcome from './Welcome.tsx'

// Dev only: a production build drops both the import and the route.
const Gallery = import.meta.env.DEV ? lazy(() => import('./figure/Gallery.tsx')) : null

/** An invite link opened while signed out: keep the code for sign-in, then show the welcome. */
function InviteWelcome() {
  const { code } = useParams()
  useEffect(() => {
    if (code) rememberInvite(code)
  }, [code])
  return <Welcome invited />
}

/**
 * An invite link opened before setup is done: keep the code, so it is used once setup finishes.
 * Not when it is the code this page just signed up with, which is already spent.
 */
function KeepInvite() {
  const { code } = useParams()
  useEffect(() => {
    if (code && !wasSent(code)) rememberInvite(code)
  }, [code])
  return <Navigate to="/setup" replace />
}

/** Any other path once set up: a code kept from before setup goes to its invite page, else the Feed. */
function AfterSetup() {
  const [code] = useState(peekInvite)
  return <Navigate to={code ? `/invite/${encodeURIComponent(code)}` : '/'} replace />
}

function inviteNotice(use: InviteUse): string {
  if (use.result === 'own') return "That's your own invite link."
  if (use.result === 'requested') return `Request sent to ${use.to.name}.`
  return use.status === 'accepted' ? `You and ${use.to.name} are already connected.` : `You already have a request with ${use.to.name}.`
}

// The sign-up sentence ("to join") does not fit someone who already has an account.
const LINK_NEEDED = "That invite link doesn't work anymore. Ask your friend for a new one."

/**
 * An invite link opened while signed in: use it once, then show Friends with what happened.
 * Signing in on the link already sent the code, so then this just goes on to the Feed.
 */
function OpenInvite() {
  const { code } = useParams()
  const navigate = useNavigate()
  // Survives StrictMode's second effect run, so the link is used once.
  const started = useRef(false)
  const [signedInWithIt] = useState(() => !code || wasSent(code))
  // False once they have moved elsewhere, so a late reply does not pull them back.
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    if (started.current || signedInWithIt || !code) return
    started.current = true
    // A code kept from before setup is this one: drop it, so it is used once.
    takeInvite()
    void openInvite(code)
      .then(inviteNotice, (e: unknown) => (e instanceof ApiError && e.code === 'invite_needed' ? LINK_NEEDED : messageOf(e)))
      .then((notice) => {
        if (live.current) void navigate('/friends', { replace: true, state: { notice } })
      })
  }, [code, navigate, signedInWithIt])
  if (signedInWithIt) return <Navigate to="/" replace />
  return (
    <p role="status" className="page-lede">
      Opening the invite
    </p>
  )
}

/** Everything inside the router, so tests can wrap it in a MemoryRouter with a fake auth value. */
export function AppRoutes() {
  const auth = useAuth()
  const { pathname } = useLocation()

  // Ahead of the auth states, so the gallery needs no sign-in.
  if (import.meta.env.DEV && Gallery && pathname.replace(/\/$/, '') === '/dev/figures') {
    return (
      <Suspense fallback={null}>
        <Gallery />
      </Suspense>
    )
  }

  if (auth.status === 'loading') {
    return (
      <p role="status" className="app-status">
        Loading
      </p>
    )
  }

  if (auth.status === 'error') {
    return (
      <div className="app-status">
        <p role="alert">{auth.error}</p>
        <button type="button" className="btn btn-primary" onClick={auth.retry}>
          Retry
        </button>
      </div>
    )
  }

  if (auth.status === 'signed_out') {
    return (
      <Routes>
        <Route path="/invite/:code" element={<InviteWelcome />} />
        <Route path="*" element={<Welcome />} />
      </Routes>
    )
  }

  // Every path leads to setup until the face and name steps are done, deep links included.
  if (!auth.me?.onboarded) {
    return (
      <Routes>
        <Route path="/setup" element={<Onboarding />} />
        <Route path="/invite/:code" element={<KeepInvite />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    )
  }

  // Once onboarded, /setup falls through to the catch-all and goes to the Feed, or to a kept invite.
  return (
    <StepMediaProvider key={auth.me.id}>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Feed />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="friends" element={<Friends />} />
          <Route path="send" element={<Send />} />
          <Route path="profile" element={<Profile />} />
          <Route path="invite/:code" element={<OpenInvite />} />
        </Route>
        <Route path="*" element={<AfterSetup />} />
      </Routes>
    </StepMediaProvider>
  )
}

export default function SocialApp() {
  return (
    <div className="social-app">
      <AuthProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </div>
  )
}
