import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import * as api from './api.ts'

type State =
  | { status: 'loading' | 'signed_out'; me: null; error: null }
  | { status: 'signed_in'; me: api.Me; error: null }
  | { status: 'error'; me: null; error: string }

export type Auth = {
  status: State['status']
  me: api.Me | null
  error: string | null
  retry(): void
  signedIn(me: api.Me): void
  /** Rejects with an ApiError, and stays signed in, when the Worker could not end the session. */
  signOut(): Promise<void>
}

const LOADING: State = { status: 'loading', me: null, error: null }
const SIGNED_OUT: State = { status: 'signed_out', me: null, error: null }

/** Exported so component tests can supply a fake value. */
export const AuthContext = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(LOADING)

  const signedIn = useCallback((me: api.Me) => setState({ status: 'signed_in', me, error: null }), [])

  const load = useCallback(() => {
    api.getMe().then(
      (me) => (me ? signedIn(me) : setState(SIGNED_OUT)),
      (e: Error) => setState({ status: 'error', me: null, error: e.message }),
    )
  }, [signedIn])

  useEffect(load, [load])

  const retry = useCallback(() => {
    setState(LOADING)
    load()
  }, [load])

  const signOut = useCallback(async () => {
    await api.signOut()
    setState(SIGNED_OUT)
  }, [])

  return <AuthContext value={{ ...state, retry, signedIn, signOut }}>{children}</AuthContext>
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth needs an AuthProvider')
  return auth
}
