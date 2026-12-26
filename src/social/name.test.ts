import { expect, test } from 'vitest'
import { BAD_NAME, HIDDEN_CHARS_NAME, MAX_NAME, checkName, looksEmpty } from './name.ts'

test('a trimmed name of 1 to 40 characters is valid', () => {
  expect(checkName('  Maya  ')).toEqual({ trimmed: 'Maya', valid: true, message: '' })
  expect(checkName('M'.repeat(MAX_NAME)).valid).toBe(true)
})

test('an empty field is invalid but shows no message', () => {
  expect(checkName('')).toMatchObject({ valid: false, message: '' })
})

test('41 characters shows the length message', () => {
  expect(checkName('M'.repeat(41))).toMatchObject({ valid: false, message: BAD_NAME })
})

test.each([
  ['a newline', 'Ma\nya'],
  ['a right-to-left override', 'Maya\u202Egnp.exe'],
  ['a bidi isolate', '\u2066Maya\u2069'],
  ['a tab', 'Ma\tya'],
  ['a left-to-right mark', 'Maya\u200E'],
  ['a right-to-left mark', '\u200FMaya'],
  ['an Arabic letter mark', 'Ma\u061Cya'],
])('a name with %s is refused with its own message', (_why, name) => {
  expect(checkName(name)).toMatchObject({ valid: false, message: HIDDEN_CHARS_NAME })
})

test('emoji and accented letters are fine', () => {
  expect(checkName('Zoë 🫐').valid).toBe(true)
})

test.each([
  ['a zero-width space', '\u200B'],
  ['a word joiner', '\u2060'],
  ['a byte order mark', '\uFEFF'],
  ['a joiner between spaces', ' \u200D '],
  ['several zero-width characters', '\u200B\u200C\u200D'],
])('a name of only %s is refused with the hidden-character message', (_why, name) => {
  expect(checkName(name)).toMatchObject({ valid: false, message: HIDDEN_CHARS_NAME })
})

test('inner joiners stay valid: a Persian name with a ZWNJ, and an emoji ZWJ sequence', () => {
  expect(checkName('\u0645\u06CC\u200C\u0631\u0648\u062F').valid).toBe(true)
  expect(checkName('Sam \u{1F469}\u200D\u{1F373}').valid).toBe(true)
})

test('looksEmpty says what the Worker says', () => {
  for (const blank of ['', '  ', '\u200B', ' \u200B\uFEFF\n']) expect(looksEmpty(blank)).toBe(true)
  for (const seen of ['a', 'a\u200B']) expect(looksEmpty(seen)).toBe(false)
})
