import { describe, expect, it } from 'vitest'
import { fitWithin } from './encode.ts'

describe('fitWithin', () => {
  it.each([
    ['shrinks a landscape photo to the long edge', 4000, 3000, { width: 1600, height: 1200 }],
    ['shrinks a portrait photo to the long edge', 3000, 4000, { width: 1200, height: 1600 }],
    ['leaves a small photo as it is', 800, 600, { width: 800, height: 600 }],
    ['never makes a thin photo thinner than 1 px', 10_000, 2, { width: 1600, height: 1 }],
  ])('%s', (_name, width, height, fitted) => {
    expect(fitWithin(width, height, 1600)).toEqual(fitted)
  })
})
