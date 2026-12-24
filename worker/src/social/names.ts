/** Rules for names shown to other people. */

/** Control characters break one-line layouts; bidi marks, overrides and isolates can make a name display as other text. */
export const HIDDEN_CHARS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u

/** Characters with no width. Inner joiners are part of Persian names and emoji, so they are kept. */
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/gu

export const MAX_CHOSEN_NAME = 40

const STRIP = new RegExp(HIDDEN_CHARS.source, 'gu')

/** True when nothing is left to see: blank once the zero-width characters are gone. */
export function looksEmpty(name: string): boolean {
  return name.replace(ZERO_WIDTH, '').trim() === ''
}

/**
 * A name from Google, made safe to store: hidden characters removed, trimmed, cut to MAX_CHOSEN_NAME,
 * and "Friend" if nothing visible is left. The cut never leaves half of a surrogate pair.
 */
export function cleanName(raw: string): string {
  let name = raw.replace(STRIP, '').trim().slice(0, MAX_CHOSEN_NAME)
  if (/[\uD800-\uDBFF]$/.test(name)) name = name.slice(0, -1)
  return looksEmpty(name) ? 'Friend' : name.trimEnd()
}
