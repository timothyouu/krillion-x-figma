import { describe, expect, it } from 'vitest'
import { MEASURE_FADE_MS, MEASURE_HOLD_MS, measureLabel, measureLifetimeMs, rulerBracket } from './depthMeasure'
import { sinkDurationMs } from './diveMotion'

describe('ruler bracket geometry', () => {
  it('spans 22 px per 100 px of depth up from the YOU guide', () => {
    expect(rulerBracket(600, 285)).toEqual({ top: 285 - 132, height: 132, clipped: false })
    expect(rulerBracket(100, 285)).toEqual({ top: 263, height: 22, clipped: false })
    expect(rulerBracket(1000, 285)).toEqual({ top: 65, height: 220, clipped: false })
  })

  it('keeps its bottom on the guide and clips the top on short screens', () => {
    // 30dvh of a 500 px tall window puts the guide at 150 px.
    const bracket = rulerBracket(1000, 150)
    expect(bracket).toEqual({ top: 8, height: 142, clipped: true })
    expect(bracket!.top + bracket!.height).toBe(150)
  })

  it('handles the overplayed half-step depth', () => {
    expect(rulerBracket(150, 200)?.height).toBeCloseTo(33)
  })

  it('draws nothing for an unscored answer or a hidden ruler', () => {
    expect(rulerBracket(0, 285)).toBeNull()
    expect(rulerBracket(-10, 285)).toBeNull()
    expect(rulerBracket(600, 0)).toBeNull()
    expect(rulerBracket(600, Number.NaN)).toBeNull()
  })
})

describe('measurement label and timing', () => {
  it('reads +N px, or a short +N on narrow phones', () => {
    expect(measureLabel(600, false)).toBe('+600 px')
    expect(measureLabel(1000, false)).toBe('+1,000 px')
    expect(measureLabel(1000, true)).toBe('+1,000')
  })

  it('lands with the fall, holds, then fades; reduced motion only holds and fades', () => {
    const fall = sinkDurationMs('rare')
    expect(measureLifetimeMs(fall, false)).toBe(fall + MEASURE_HOLD_MS + MEASURE_FADE_MS)
    expect(measureLifetimeMs(fall, true)).toBe(MEASURE_HOLD_MS + MEASURE_FADE_MS)
  })
})
