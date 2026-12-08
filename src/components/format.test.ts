import { describe, expect, it } from 'vitest'
import { formatAgainstTarget } from './format.ts'

describe('formatAgainstTarget', () => {
  it('shows the target exactly and the value with matching precision', () => {
    expect(formatAgainstTarget(13.6, 13.75)).toEqual({ value: '13.6', target: '13.75' })
    expect(formatAgainstTarget(182.4, 77.5)).toEqual({ value: '182.4', target: '77.5' })
  })

  it('never lets rounding make a missed target look met', () => {
    expect(formatAgainstTarget(13.749, 13.75)).toEqual({ value: '13.749', target: '13.75' })
    expect(formatAgainstTarget(249.6, 250)).toEqual({ value: '249.6', target: '250' })
    expect(formatAgainstTarget(649.7, 650)).toEqual({ value: '649.7', target: '650' })
    expect(formatAgainstTarget(1.96, 2)).toEqual({ value: '1.96', target: '2' })
    expect(formatAgainstTarget(13.7499999, 13.75)).toEqual({ value: 'under 13.75', target: '13.75' })
  })

  it('shows a value at or above the target plainly', () => {
    expect(formatAgainstTarget(13.75, 13.75)).toEqual({ value: '13.75', target: '13.75' })
    expect(formatAgainstTarget(250, 250)).toEqual({ value: '250', target: '250' })
  })
})
