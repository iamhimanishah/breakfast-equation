import { describe, expect, it } from 'vitest'
import { socialAppOn } from './flag.ts'

describe('socialAppOn', () => {
  it.each([true, false])("is on for 'on' (DEV %s)", (DEV) => {
    expect(socialAppOn({ VITE_SOCIAL_APP: 'on', DEV })).toBe(true)
  })

  it.each([true, false])("is off for 'off' (DEV %s)", (DEV) => {
    expect(socialAppOn({ VITE_SOCIAL_APP: 'off', DEV })).toBe(false)
  })

  it.each([undefined, ''])('follows DEV when the flag is %j', (VITE_SOCIAL_APP) => {
    expect(socialAppOn({ VITE_SOCIAL_APP, DEV: true })).toBe(true)
    expect(socialAppOn({ VITE_SOCIAL_APP, DEV: false })).toBe(false)
  })

  it('ignores surrounding spaces and case', () => {
    expect(socialAppOn({ VITE_SOCIAL_APP: ' ON ', DEV: false })).toBe(true)
    expect(socialAppOn({ VITE_SOCIAL_APP: ' Off ', DEV: true })).toBe(false)
  })
})
