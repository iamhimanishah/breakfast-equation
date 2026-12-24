import { expect, test } from 'vitest'
import { BAD_NAME, HIDDEN_CHARS_NAME, MAX_NAME, checkName } from './name.ts'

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
])('a name with %s is refused with its own message', (_why, name) => {
  expect(checkName(name)).toMatchObject({ valid: false, message: HIDDEN_CHARS_NAME })
})

test('emoji and accented letters are fine', () => {
  expect(checkName('Zoë 🫐').valid).toBe(true)
})
