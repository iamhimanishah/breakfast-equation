import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, devSignIn, signInWithGoogle, type Me } from './api.ts'
import { useAuth } from './auth-context.ts'
import GoogleButton from './google-button.tsx'
import { hasInvite, rememberInvite, takeInvite } from './invite.ts'
import Mascot from './Mascot.tsx'

const FALLBACK = 'Something went wrong on our side. Try again.'

/**
 * The signed-out screen. `invited` is set on an invite link, where the code is stored after this
 * first renders.
 */
export default function Welcome({ invited = false }: { invited?: boolean }) {
  const { signedIn } = useAuth()
  const [remembered] = useState(hasInvite)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)

  useEffect(() => {
    document.title = 'Breakfast Equation'
  }, [])

  // The invite code is used once, so it is taken only as the request goes out, and put back if
  // the request fails for any reason, so a retry still carries it.
  async function signIn(send: (invite?: string) => Promise<Me>) {
    if (busy.current) return
    busy.current = true
    setError('')
    setPending(true)
    const invite = takeInvite()
    try {
      signedIn(await send(invite))
    } catch (e) {
      if (invite) rememberInvite(invite)
      setError(e instanceof ApiError ? e.message : FALLBACK)
      setPending(false)
    } finally {
      busy.current = false
    }
  }

  function onCredential(credential: string) {
    void signIn((invite) => signInWithGoogle(credential, invite))
  }

  function onDevSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const name = String(form.get('name') ?? '').trim()
    void signIn((invite) => devSignIn(email, name, invite))
  }

  return (
    <main className="welcome">
      <div className="welcome-head">
        <Mascot size={72} />
        <h1 className="welcome-title">Breakfast Equation</h1>
        <p className="welcome-lede">Send a recipe. They get one watch.</p>
      </div>
      <div className="welcome-actions">
        {(invited || remembered) && (
          <p className="welcome-invite">You've been invited. Sign in with Google to join.</p>
        )}
        <div className="welcome-signin">
          {/* Google's button sits in its own iframe, so inert is what stops a second press. */}
          <div className="welcome-google" inert={pending}>
            <GoogleButton onCredential={onCredential} />
          </div>
          <p className="welcome-note welcome-pending" aria-live="polite">
            {pending ? 'Signing you in' : ''}
          </p>
          <p className="welcome-error" aria-live="polite">
            {error}
          </p>
        </div>
        {import.meta.env.DEV && (
          <form className="dev-form card" onSubmit={onDevSubmit}>
            <div>
              <label className="lbl" htmlFor="dev-email">
                Email
              </label>
              <input id="dev-email" name="email" type="email" required className="field" autoComplete="off" />
            </div>
            <div>
              <label className="lbl" htmlFor="dev-name">
                Name
              </label>
              <input id="dev-name" name="name" type="text" required className="field" autoComplete="off" />
            </div>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              Dev sign-in
            </button>
          </form>
        )}
      </div>
    </main>
  )
}
