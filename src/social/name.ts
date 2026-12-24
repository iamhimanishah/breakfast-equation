// The name rules, shared by onboarding and Profile.
export const MAX_NAME = 40
export const BAD_NAME = 'Use 1 to 40 characters.'

/** Counted as the server counts: String.length after trimming. An empty field shows no message. */
export function checkName(name: string) {
  const trimmed = name.trim()
  const valid = trimmed.length >= 1 && trimmed.length <= MAX_NAME
  return { trimmed, valid, message: valid || name === '' ? '' : BAD_NAME }
}
