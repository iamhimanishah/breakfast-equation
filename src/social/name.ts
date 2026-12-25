// The name rules, shared by onboarding and Profile.
export const MAX_NAME = 40
export const BAD_NAME = 'Use 1 to 40 characters.'
export const HIDDEN_CHARS_NAME = "That name has a hidden character we can't use. Try typing it again."

/** Same rule as the server: control characters and bidi marks, overrides or isolates are refused. */
const HIDDEN_CHARS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u

/** Characters with no width. Inner joiners are part of Persian names and emoji, so they are allowed. */
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/u
const ALL_ZERO_WIDTH = new RegExp(ZERO_WIDTH.source, 'gu')

/** Blank once the zero-width characters are gone, as the Worker's function of the same name. */
export function looksEmpty(value: string): boolean {
  return value.replace(ALL_ZERO_WIDTH, '').trim() === ''
}

/** Counted as the server counts: String.length after trimming. An empty field shows no message. */
export function checkName(name: string) {
  const trimmed = name.trim()
  if (HIDDEN_CHARS.test(trimmed) || (ZERO_WIDTH.test(name) && looksEmpty(name))) return { trimmed, valid: false, message: HIDDEN_CHARS_NAME }
  const valid = trimmed.length >= 1 && trimmed.length <= MAX_NAME
  return { trimmed, valid, message: valid || name === '' ? '' : BAD_NAME }
}
