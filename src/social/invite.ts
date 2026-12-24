// Holds an invite code from an /invite/:code link until the person signs in. Storage can be
// blocked (private mode, settings); the app then just goes on without the code.
const KEY = 'breakfast-equation:invite'

// Codes this page has sent with a sign-in. The address still shows /invite/:code once signed in,
// and that code is spent (or did what it could), so it must not be kept or used again.
const sent = new Set<string>()

export function rememberInvite(code: string): void {
  sent.delete(code)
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
    if (code !== null) sent.add(code)
    return code ?? undefined
  } catch {
    return undefined
  }
}

/** The waiting code, if any, without using it. */
export function peekInvite(): string | undefined {
  try {
    return sessionStorage.getItem(KEY) ?? undefined
  } catch {
    return undefined
  }
}

/** Whether a code is waiting, without using it. */
export function hasInvite(): boolean {
  return peekInvite() !== undefined
}

/** Whether this page already sent the code with a sign-in. */
export function wasSent(code: string): boolean {
  return sent.has(code)
}
