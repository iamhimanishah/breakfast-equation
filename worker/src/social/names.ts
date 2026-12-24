/** Rules for names shown to other people. */

/** Control characters break one-line layouts; bidi overrides and isolates can make a name display as other text. */
export const HIDDEN_CHARS = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u

/** Characters with no width: a name made only of these looks empty. */
export const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/u

export const MAX_CHOSEN_NAME = 40

const STRIP = new RegExp(`${HIDDEN_CHARS.source}|${ZERO_WIDTH.source}`, 'gu')

/**
 * A name from Google, made safe to store: hidden and zero-width characters removed, trimmed, cut to
 * MAX_CHOSEN_NAME, and "Friend" if nothing is left. The cut never leaves half of a surrogate pair.
 */
export function cleanName(raw: string): string {
  let name = raw.replace(STRIP, '').trim().slice(0, MAX_CHOSEN_NAME)
  if (/[\uD800-\uDBFF]$/.test(name)) name = name.slice(0, -1)
  return name.trimEnd() || 'Friend'
}
