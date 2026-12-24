import { describe, expect, it } from 'vitest'
import { cleanName } from '../src/social/names.ts'

describe('cleanName', () => {
  it.each([
    ['a name made only of a zero-width space', '\u200B', 'Friend'],
    ['an empty name', '', 'Friend'],
    ['a blank name', '   ', 'Friend'],
    ['a bidi override inside a name', 'Ma\u202Eya', 'Maya'],
    ['control characters, keeping inner joiners', '\uFEFFMa\u200Dy\u0007a', 'Ma\u200Dya'],
    ['direction marks', '\u200EMa\u061Cya\u200F', 'Maya'],
    ['a Persian name with a zero-width non-joiner', '\u0639\u0644\u06CC\u200C\u0631\u0636\u0627', '\u0639\u0644\u06CC\u200C\u0631\u0636\u0627'],
    ['an emoji joined with a ZWJ', 'Maya \u{1F469}\u200D\u{1F373}', 'Maya \u{1F469}\u200D\u{1F373}'],
    ['a name of only zero-width characters and spaces', '\u200D \u2060', 'Friend'],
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
