import { describe, expect, it } from 'vitest'
import { FRAME_HEIGHT, FRAME_WIDTH, IDENTITY, MIN_FRAME_WIDTH, boardLayout, fitTransform, focusTransform, transformCss } from './zoomFit'

describe('fitTransform', () => {
  it('scales a tall board down to the viewport height and centres it', () => {
    const t = fitTransform({ width: 500, height: 400 }, { width: 400, height: 736 }, { padding: 16 })
    expect(t.scale).toBeCloseTo(368 / 736, 3)
    // Board drawn at 200 px wide, centred horizontally; height fills the padded box.
    expect(t.x).toBeCloseTo((500 - 200) / 2, 2)
    expect(t.y).toBeCloseTo(16, 2)
  })

  it('never enlarges past maxScale', () => {
    const t = fitTransform({ width: 1000, height: 1000 }, { width: 100, height: 100 })
    expect(t.scale).toBe(1)
    expect(t.x).toBe(450)
    expect(t.y).toBe(450)
  })

  it('centres within the space left of an inset', () => {
    const t = fitTransform({ width: 600, height: 400 }, { width: 100, height: 100 }, { insetRight: 200 })
    expect(t.x).toBe((400 - 100) / 2)
  })

  it('keeps clear of a bottom inset', () => {
    const t = fitTransform({ width: 400, height: 400 }, { width: 100, height: 400 }, { padding: 0, insetBottom: 100 })
    expect(t.scale).toBe(0.75)
    expect(t.y + 400 * t.scale).toBeLessThanOrEqual(300)
  })

  it('returns identity for unmeasured sizes', () => {
    expect(fitTransform({ width: 0, height: 0 }, { width: 10, height: 10 })).toEqual(IDENTITY)
    expect(fitTransform({ width: 10, height: 10 }, { width: 0, height: 10 })).toEqual(IDENTITY)
  })
})

describe('focusTransform', () => {
  const viewport = { width: 520, height: 416 }
  const frame = { x: 64, y: 604, width: 340, height: 116 }

  it('centres the frame at the requested zoom when it fits', () => {
    const t = focusTransform({ width: 1000, height: 800 }, frame, { zoom: 1.4 })
    expect(t.scale).toBe(1.4)
    expect(t.x + (frame.x + frame.width / 2) * t.scale).toBeCloseTo(500, 2)
    expect(t.y + (frame.y + frame.height / 2) * t.scale).toBeCloseTo(400, 2)
  })

  it('clamps the zoom so the frame stays inside the padded viewport', () => {
    const t = focusTransform(viewport, frame, { zoom: 2, padding: 16 })
    expect(t.scale).toBeCloseTo((520 - 32) / 340, 3)
    const left = t.x + frame.x * t.scale
    expect(left).toBeGreaterThanOrEqual(15.9)
    expect(left + frame.width * t.scale).toBeLessThanOrEqual(504.1)
  })

  it('centres in the space left of the replay track', () => {
    const t = focusTransform(viewport, frame, { zoom: 1, insetRight: 160 })
    expect(t.x + (frame.x + frame.width / 2) * t.scale).toBeCloseTo((520 - 160) / 2, 2)
  })

  it('caps the inset at half the viewport', () => {
    const t = focusTransform(viewport, frame, { zoom: 1, insetRight: 5000 })
    expect(t.x + (frame.x + frame.width / 2) * t.scale).toBeCloseTo(130, 2)
  })
})

describe('boardLayout sizing', () => {
  it('sizes frames to the viewport so the overview fits near 1:1', () => {
    // 1280 × 832: the board card's viewport is about 470 × 549.
    const { size } = boardLayout(5, 470)
    expect(fitTransform({ width: 470, height: 549 }, size).scale).toBeGreaterThanOrEqual(0.9)
    // Phone: about 300 wide.
    const phone = boardLayout(5, 300)
    expect(phone.frames[0]!.width).toBeGreaterThanOrEqual(MIN_FRAME_WIDTH)
    expect(fitTransform({ width: 300, height: 557 }, phone.size).scale).toBeGreaterThanOrEqual(0.85)
    // 320 × 568 phone: about 246 × 510.
    const small = boardLayout(5, 246)
    expect(fitTransform({ width: 246, height: 510 }, small.size).scale).toBeGreaterThanOrEqual(0.84)
  })
})

describe('boardLayout', () => {
  it('stacks frames vertically with an alternating nudge', () => {
    const { frames, size } = boardLayout(5)
    expect(frames).toHaveLength(5)
    expect(frames[1]!.x).toBeGreaterThan(frames[0]!.x)
    expect(frames[2]!.x).toBe(frames[0]!.x)
    for (let i = 1; i < frames.length; i += 1) expect(frames[i]!.y).toBeGreaterThan(frames[i - 1]!.y + FRAME_HEIGHT)
    const last = frames[4]!
    expect(size.height).toBeGreaterThan(last.y + last.height)
    expect(size.width).toBeGreaterThanOrEqual(frames[1]!.x + FRAME_WIDTH)
  })

  it('handles an empty board', () => {
    expect(boardLayout(0).frames).toEqual([])
    expect(boardLayout(0).size.height).toBeGreaterThan(0)
  })
})

describe('transformCss', () => {
  it('writes translate then scale', () => {
    expect(transformCss({ x: 10, y: -4.5, scale: 0.5 })).toBe('translate(10px, -4.5px) scale(0.5)')
  })
})
