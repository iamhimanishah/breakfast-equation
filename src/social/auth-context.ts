import { createContext, useContext } from 'react'
import type { Me } from './api.ts'

export type Auth = {
  status: 'loading' | 'signed_out' | 'signed_in' | 'error'
  me: Me | null
  error: string | null
  retry(): void
  signedIn(me: Me): void
  /** Replaces the signed-in user, after a change such as a new name or face. */
  setMe(me: Me): void
  /** Rejects with an ApiError, and stays signed in, when the Worker could not end the session. */
  signOut(): Promise<void>
}

/** Filled by AuthProvider (auth.tsx). Component tests supply a fake value directly. */
export const AuthContext = createContext<Auth | null>(null)

export function useAuth(): Auth {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth needs an AuthProvider')
  return auth
}
