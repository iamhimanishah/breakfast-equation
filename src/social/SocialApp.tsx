import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router'
import './fonts.ts'
import './theme.css'
import { useAuth } from './auth-context.ts'
import { AuthProvider } from './auth.tsx'
import { rememberInvite } from './invite.ts'
import { Feed, Friends, Inbox, Profile, Send } from './pages.tsx'
import Shell from './Shell.tsx'
import Welcome from './Welcome.tsx'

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
