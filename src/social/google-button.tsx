import { useEffect, useRef, useState } from 'react'

// Google Identity Services, the script behind "Sign in with Google". Google updates this file in
// place, so it cannot carry an integrity hash; it gets no data from us except the public client ID.
const GSI_SRC = 'https://accounts.google.com/gsi/client'

// Only the parts of google.accounts.id this file uses.
type GoogleId = {
  initialize(config: { client_id: string; callback(response: { credential: string }): void }): void
  renderButton(
    parent: HTMLElement,
    options: { type: 'standard'; theme: 'outline'; size: 'large'; shape: 'pill'; text: 'signin_with'; width: number },
  ): void
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } }
  }
}

let loading: Promise<GoogleId> | null = null
let initialized = false
// The mounted button's handler. Google is initialized once with one callback, which forwards here.
let onCredentialNow: ((credential: string) => void) | null = null

/** Adds the script once. A failed load is forgotten, so the next call tries again. */
function loadGoogleId(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = GSI_SRC
    script.async = true
    const fail = () => {
      script.remove()
      loading = null
      reject(new Error('Google sign-in did not load'))
    }
    script.addEventListener('load', () => {
      const id = window.google?.accounts?.id
      if (id) resolve(id)
      else fail()
    })
    script.addEventListener('error', fail)
    document.head.append(script)
  })
  return loading
}

/** Google's own sign-in button. Hands the ID token (a credential) to onCredential. */
export default function GoogleButton({ onCredential }: { onCredential(credential: string): void }) {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim()
  const slot = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const region = useRef<HTMLDivElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  // True after the person pressed Try again, so a second failure puts focus on the new button.
  const retried = useRef(false)

  useEffect(() => {
    if (failed && retried.current) retryButton.current?.focus()
  }, [failed])

  useEffect(() => {
    onCredentialNow = onCredential
    return () => {
      if (onCredentialNow === onCredential) onCredentialNow = null
    }
  }, [onCredential])

  useEffect(() => {
    if (!clientId) return
    let live = true
    loadGoogleId().then(
      (id) => {
        if (!live || !slot.current) return
        if (!initialized) {
          id.initialize({ client_id: clientId, callback: ({ credential }) => onCredentialNow?.(credential) })
          initialized = true
        }
        id.renderButton(slot.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'signin_with',
          width: 280,
        })
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [clientId, attempt])

  if (!clientId) return <p className="welcome-note">Google sign-in isn't set up for this build.</p>

  // One live region that stays mounted, so the note is announced, and so focus has somewhere to
  // stay (the region itself) while Try again is gone during a retry.
  return (
    <>
      {!failed && <div ref={slot} className="google-slot" />}
      <div ref={region} className="welcome-retry" aria-live="polite" tabIndex={-1}>
        {failed && (
          <>
            <p className="welcome-note">Google sign-in couldn't load. Check your connection and try again.</p>
            <button
              ref={retryButton}
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                retried.current = true
                region.current?.focus()
                setFailed(false)
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </button>
          </>
        )}
      </div>
    </>
  )
}
