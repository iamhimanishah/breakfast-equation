import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router'
import './fonts.ts'
import './theme.css'
import { useAuth } from './auth-context.ts'
import { AuthProvider } from './auth.tsx'
import { rememberInvite } from './invite.ts'
import Onboarding from './Onboarding.tsx'
import Feed from './Feed.tsx'
import Friends from './Friends.tsx'
import { Inbox, Profile, Send } from './pages.tsx'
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
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    )
  }

  // Once onboarded, /setup falls through to the catch-all and goes to the Feed.
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Feed />} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="friends" element={<Friends />} />
        <Route path="send" element={<Send />} />
        <Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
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
