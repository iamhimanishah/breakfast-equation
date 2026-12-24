import { expect, test } from 'vitest'
import { exactWhen, formatWhen } from './time.ts'

// Local times throughout, so the bands hold in any timezone.
const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => new Date(y, m, d, h, min, s).getTime()
const NOW = at(2026, 11, 23, 15, 0)

test('under a minute is just now, and a clock a little ahead is too', () => {
  expect(formatWhen(NOW, NOW)).toBe('just now')
  expect(formatWhen(NOW - 59_000, NOW)).toBe('just now')
  expect(formatWhen(NOW + 5_000, NOW)).toBe('just now')
})

test('under an hour counts minutes', () => {
  expect(formatWhen(NOW - 60_000, NOW)).toBe('1 min ago')
  expect(formatWhen(NOW - 5 * 60_000, NOW)).toBe('5 min ago')
  expect(formatWhen(NOW - 59 * 60_000 - 59_000, NOW)).toBe('59 min ago')
})

test('under a day counts hours, even across midnight', () => {
  expect(formatWhen(NOW - 3_600_000, NOW)).toBe('1 h ago')
  expect(formatWhen(NOW - 3 * 3_600_000 - 1_000, NOW)).toBe('3 h ago')
  // 23:00 yesterday, seen at 01:00: 2 hours, not "yesterday".
  expect(formatWhen(at(2026, 11, 22, 23, 0), at(2026, 11, 23, 1, 0))).toBe('2 h ago')
})

test('a day or more ago on the previous calendar day is yesterday', () => {
  expect(formatWhen(at(2026, 11, 22, 9, 0), NOW)).toBe('yesterday')
  // The first second of yesterday, seen just after midnight.
  expect(formatWhen(at(2026, 11, 22, 0, 0), at(2026, 11, 23, 0, 0, 30))).toBe('yesterday')
  // Yesterday across a new year has no year.
  expect(formatWhen(at(2026, 11, 31, 8, 0), at(2027, 0, 1, 10, 0))).toBe('yesterday')
})

test('older items show the date, with the year when it is not this year', () => {
  // The last second before yesterday, seen just after midnight.
  expect(formatWhen(at(2026, 11, 21, 23, 59, 59), at(2026, 11, 23, 0, 0, 30))).toBe('Dec 21')
  expect(formatWhen(at(2026, 11, 12, 10, 0), NOW)).toBe('Dec 12')
  expect(formatWhen(at(2025, 11, 12, 10, 0), NOW)).toBe('Dec 12, 2025')
  expect(formatWhen(at(2026, 11, 30, 10, 0), at(2027, 0, 1, 10, 0))).toBe('Dec 30, 2026')
})

test('the locale sets the date words', () => {
  expect(formatWhen(at(2026, 11, 12, 10, 0), NOW, 'de-DE')).toBe('12. Dez.')
})

test('exactWhen gives the full date and time', () => {
  expect(exactWhen(at(2026, 11, 12, 15, 4))).toMatch(/^Dec 12, 2026, 3:04\sPM$/)
})
