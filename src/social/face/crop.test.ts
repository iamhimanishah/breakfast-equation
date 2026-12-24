import { describe, expect, it } from 'vitest'
import { centerCrop, clampCrop, cropFromFace, defaultVideoCrop, panZoom } from './crop.ts'

describe('cropFromFace', () => {
  it('centers on the box, 0.42 of the way down, with a side 1.6 times the larger edge', () => {
    expect(cropFromFace({ x: 100, y: 50, width: 200, height: 250 })).toEqual({ cx: 200, cy: 155, side: 400 })
  })
})

describe('defaultVideoCrop', () => {
  it('maps the oval of the 640 x 480 stage onto a 1280 x 960 frame', () => {
    expect(defaultVideoCrop(1280, 960)).toEqual({ cx: 640, cy: 460, side: 560 })
  })

  it('accounts for the cover crop of a wider frame', () => {
    // 1280 x 720 scaled by 0.6667 to cover 640 x 480: 853 wide, so 106.7 px cut on each side.
    const c = defaultVideoCrop(1280, 720)
    expect(c.cx).toBeCloseTo(640)
    expect(c.cy).toBeCloseTo(345)
    expect(c.side).toBeCloseTo(420)
  })
})

describe('centerCrop', () => {
  it('is centered with a side 0.8 of the shorter edge', () => {
    expect(centerCrop(1000, 600)).toEqual({ cx: 500, cy: 300, side: 480 })
  })
})

describe('clampCrop', () => {
  it('keeps a square that pokes past the top left inside a 1000 x 600 image', () => {
    expect(clampCrop({ cx: 10, cy: 20, side: 200 }, 1000, 600)).toEqual({ cx: 100, cy: 100, side: 200 })
  })

  it('keeps a square that pokes past the bottom right inside', () => {
    expect(clampCrop({ cx: 990, cy: 590, side: 200 }, 1000, 600)).toEqual({ cx: 900, cy: 500, side: 200 })
  })

  it('never goes below 64 px', () => {
    expect(clampCrop({ cx: 500, cy: 300, side: 10 }, 1000, 600).side).toBe(64)
  })

  it('never goes above the shorter edge, 600 px', () => {
    expect(clampCrop({ cx: 500, cy: 300, side: 900 }, 1000, 600)).toEqual({ cx: 500, cy: 300, side: 600 })
  })
})

describe('panZoom', () => {
  it('moves and scales the crop', () => {
    expect(panZoom({ cx: 500, cy: 300, side: 200 }, 20, -10, 0.5, 1000, 600)).toEqual({ cx: 520, cy: 290, side: 100 })
  })

  it('stops at the edge when panned past it', () => {
    expect(panZoom({ cx: 500, cy: 300, side: 200 }, 5000, -5000, 1, 1000, 600)).toEqual({ cx: 900, cy: 100, side: 200 })
  })
})
