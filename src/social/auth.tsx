import { useCallback, useEffect, useState, type ReactNode } from 'react'
import * as api from './api.ts'
import { AuthContext } from './auth-context.ts'
import { clearKept } from './inbox/kept.ts'

type State =
  | { status: 'loading' | 'signed_out'; me: null; error: null }
  | { status: 'signed_in'; me: api.Me; error: null }
  | { status: 'error'; me: null; error: string }

const LOADING: State = { status: 'loading', me: null, error: null }
const SIGNED_OUT: State = { status: 'signed_out', me: null, error: null }

/** No session any more: nothing of the last person's is kept for whoever signs in next. */
function signedOut(): State {
  clearKept()
  return SIGNED_OUT
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(LOADING)

  const signedIn = useCallback((me: api.Me) => setState({ status: 'signed_in', me, error: null }), [])

  const load = useCallback(() => {
    api.getMe().then(
      (me) => (me ? signedIn(me) : setState(signedOut())),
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
    setState(signedOut())
  }, [])

  return <AuthContext value={{ ...state, retry, signedIn, setMe: signedIn, signOut }}>{children}</AuthContext>
}
