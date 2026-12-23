// Holds an invite code from an /invite/:code link until the person signs in. Storage can be
// blocked (private mode, settings); the app then just goes on without the code.
const KEY = 'breakfast-equation:invite'

export function rememberInvite(code: string): void {
  try {
    sessionStorage.setItem(KEY, code)
  } catch {
    // ignored
  }
}

/** The remembered code, removed so it is used once. */
export function takeInvite(): string | undefined {
  try {
    const code = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    return code ?? undefined
  } catch {
    return undefined
  }
}

/** Whether a code is waiting, without using it. */
export function hasInvite(): boolean {
  try {
    return sessionStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}
