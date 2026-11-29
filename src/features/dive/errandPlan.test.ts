import { describe, expect, it } from 'vitest'
import { chooseNoEchoStop, cursorFootprint, cursorPathCrossesRect, planRareErrandStart, rectsOverlap, segmentCrossesRect, type Rect } from './errandPlan'

// Measured layouts: the answer form sits under the no-echo line at the bottom of the play column.
const desktop = {
  viewport: { width: 1280, height: 832 },
  form: { left: 199, top: 720, width: 882, height: 63 },
  line: { left: 199, top: 680, width: 882, height: 36 },
}
const tablet = {
  viewport: { width: 768, height: 1024 },
  form: { left: 24, top: 880, width: 720, height: 63 },
  line: { left: 24, top: 840, width: 720, height: 36 },
}
const phone = {
  viewport: { width: 390, height: 844 },
  form: { left: 16, top: 770, width: 358, height: 63 },
  line: { left: 16, top: 730, width: 358, height: 36 },
}

function assertClear(stop: NonNullable<ReturnType<typeof chooseNoEchoStop>>, keepOut: Rect[]) {
  const footprint = cursorFootprint(stop.point, stop.showName)
  for (const rect of keepOut) expect(rectsOverlap(footprint, rect)).toBe(false)
}

describe('no-echo stop point', () => {
  it('stops in the left margin beside the timer on a wide layout, with the name tag', () => {
    const stop = chooseNoEchoStop(desktop.form, desktop.line, desktop.viewport)
    expect(stop?.placement).toBe('margin')
    expect(stop?.showName).toBe(true)
    assertClear(stop!, [desktop.form, desktop.line])
    // Level with the timer, i.e. inside the form's vertical band.
    expect(stop!.point.y).toBeGreaterThan(desktop.form.top)
    expect(stop!.point.y).toBeLessThan(desktop.form.top + desktop.form.height)
  })

  it('drops the name tag when the margin only fits the arrow', () => {
    const form = { ...desktop.form, left: 70 }
    const stop = chooseNoEchoStop(form, { ...desktop.line, left: 70 }, desktop.viewport)
    expect(stop).toMatchObject({ placement: 'margin', showName: false })
    assertClear(stop!, [form])
  })

  it('goes just below the form when the margin is under 60 px and there is room', () => {
    const roomy = { ...tablet, viewport: { width: 768, height: 1000 }, form: { ...tablet.form, top: 700 } }
    const stop = chooseNoEchoStop(roomy.form, roomy.line, roomy.viewport)
    expect(stop?.placement).toBe('below')
    expect(stop!.point.y).toBeGreaterThan(roomy.form.top + roomy.form.height)
    assertClear(stop!, [roomy.form, roomy.line])
  })

  it('uses the arrow alone below the form when only the arrow fits', () => {
    const form = { ...tablet.form, top: tablet.viewport.height - 63 - 38 }
    const stop = chooseNoEchoStop(form, null, tablet.viewport)
    expect(stop).toMatchObject({ placement: 'below', showName: false })
  })

  it('skips the errand on a phone whose form sits at the bottom edge', () => {
    expect(chooseNoEchoStop(phone.form, phone.line, phone.viewport)).toBeNull()
  })

  it('fits under the form on a portrait tablet with the page padding below it', () => {
    const stop = chooseNoEchoStop(tablet.form, tablet.line, tablet.viewport)
    expect(stop?.placement).toBe('below')
    assertClear(stop!, [tablet.form, tablet.line])
  })

  it('never lands on the no-echo line', () => {
    // A wrapped no-echo line that reaches down past the form's top in the margin.
    const tallLine = { left: 0, top: 700, width: 1280, height: 60 }
    const stop = chooseNoEchoStop(desktop.form, tallLine, desktop.viewport)
    if (stop) assertClear(stop, [desktop.form, tallLine])
  })
})

describe('rare errand start', () => {
  const viewport = { width: 1280, height: 832 }
  const chipCorner = { x: 420, y: 400 }
  const verdict = { left: 720, top: 300, width: 330, height: 260 }

  it('borrows a roaming cursor whose path stays clear of the verdict', () => {
    expect(planRareErrandStart(chipCorner, { x: 90, y: 250 }, verdict, viewport)).toEqual({ kind: 'borrow', from: { x: 90, y: 250 } })
  })

  it('does not fly a right-margin cursor across the verdict; enters from the left edge instead', () => {
    expect(planRareErrandStart(chipCorner, { x: 1180, y: 420 }, verdict, viewport)).toEqual({
      kind: 'edge',
      side: 'left',
      from: { x: -24, y: 400 },
    })
  })

  it('enters from the nearest side edge at the chip height when no cursor is visible', () => {
    expect(planRareErrandStart({ x: 300, y: 260 }, null, null, { width: 390, height: 844 })).toMatchObject({ kind: 'edge', side: 'right' })
    expect(planRareErrandStart({ x: 150, y: 260 }, null, null, { width: 390, height: 844 })).toMatchObject({ kind: 'edge', side: 'left' })
  })

  it('switches sides when the nearest edge path would cross the verdict', () => {
    const rightChip = { x: 900, y: 400 }
    const verdictRight = { left: 1000, top: 300, width: 200, height: 200 }
    expect(planRareErrandStart(rightChip, null, verdictRight, viewport)).toMatchObject({ kind: 'edge', side: 'left' })
  })
})

describe('segment and rectangle checks', () => {
  const box = { left: 10, top: 10, width: 10, height: 10 }
  it('rejects a clear tip path when the attached name tag would sweep over the content', () => {
    const from = { x: -30, y: 30 }
    const to = { x: 0, y: 30 }
    const controls = { left: 50, top: 42, width: 100, height: 40 }
    expect(cursorPathCrossesRect(from, to, controls, false)).toBe(false)
    expect(cursorPathCrossesRect(from, to, controls, true)).toBe(true)
  })

  it('detects crossings, near misses and contained segments', () => {
    expect(segmentCrossesRect({ x: 0, y: 15 }, { x: 30, y: 15 }, box)).toBe(true)
    expect(segmentCrossesRect({ x: 0, y: 0 }, { x: 30, y: 5 }, box)).toBe(false)
    expect(segmentCrossesRect({ x: 12, y: 12 }, { x: 14, y: 14 }, box)).toBe(true)
    expect(segmentCrossesRect({ x: 0, y: 30 }, { x: 30, y: 30 }, box)).toBe(false)
  })
})
