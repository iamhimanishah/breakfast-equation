import { describe, expect, it } from 'vitest'
import { formatAgainstTarget } from './format.ts'

describe('formatAgainstTarget', () => {
  it('shows the target exactly and the value with matching precision', () => {
    expect(formatAgainstTarget(13.6, 13.75)).toEqual({ value: '13.6', target: '13.75' })
    expect(formatAgainstTarget(182.4, 77.5)).toEqual({ value: '182.4', target: '77.5' })
  })

  it('never lets rounding make a missed target look met', () => {
    expect(formatAgainstTarget(13.749, 13.75)).toEqual({ value: '13.749', target: '13.75' })
    expect(formatAgainstTarget(13.7499999, 13.75)).toEqual({ value: 'under 13.75', target: '13.75' })
  })

  it('shows a value at or above the target plainly', () => {
    expect(formatAgainstTarget(13.75, 13.75)).toEqual({ value: '13.75', target: '13.75' })
    expect(formatAgainstTarget(250, 250)).toEqual({ value: '250', target: '250' })
  })
})
