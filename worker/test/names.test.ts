import { describe, expect, it } from 'vitest'
import { cleanName } from '../src/social/names.ts'

describe('cleanName', () => {
  it.each([
    ['a name made only of a zero-width space', '\u200B', 'Friend'],
    ['an empty name', '', 'Friend'],
    ['a blank name', '   ', 'Friend'],
    ['a bidi override inside a name', 'Ma\u202Eya', 'Maya'],
    ['zero-width and control characters', '\uFEFFMa\u200Dy\u0007a\u2060', 'Maya'],
    ['spaces around a name', '  Maya R  ', 'Maya R'],
    ['a plain name', 'Maya', 'Maya'],
  ])('cleans %s', (_name, raw, clean) => {
    expect(cleanName(raw)).toBe(clean)
  })

  it('cuts a 60-character name to 40', () => {
    expect(cleanName('a'.repeat(60))).toBe('a'.repeat(40))
  })

  it('does not end on a space or half an emoji after the cut', () => {
    expect(cleanName(`${'a'.repeat(39)} bcd`)).toBe('a'.repeat(39))
    expect(cleanName(`${'a'.repeat(39)}\u{1F600}`)).toBe('a'.repeat(39))
  })
})
