// Pure geometry for the crew cursor errands during play. Every input is a viewport rectangle
// (getBoundingClientRect coordinates) so the choices can be tested without a browser.

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export interface Viewport {
  width: number
  height: number
}

// Errand cursor footprint relative to its arrow tip: the arrow box starts 2 px up-left of the
// tip, is 20 × 22, and the name tag hangs from (12, 15) inside it.
const ARROW_W = 20
const ARROW_H = 22
const NAME_W = 64
const NAME_BOTTOM = 33
const GAP = 8
const EDGE = 4
/** Narrowest left margin that can hold the cursor beside the timer. */
export const MIN_MARGIN_PX = 60

export interface NoEchoStop {
  /** Arrow tip position for runCursorErrand's `to`. */
  point: Point
  showName: boolean
  placement: 'margin' | 'below'
}

function right(rect: Rect): number {
  return rect.left + rect.width
}

function bottom(rect: Rect): number {
  return rect.top + rect.height
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < right(b) && right(a) > b.left && a.top < bottom(b) && bottom(a) > b.top
}

/** The box the errand cursor covers when its tip sits at `tip`. */
export function cursorFootprint(tip: Point, showName: boolean): Rect {
  const width = showName ? Math.max(ARROW_W, 12 + NAME_W) : ARROW_W
  const height = showName ? NAME_BOTTOM : ARROW_H
  return { left: tip.x - 2, top: tip.y - 2, width, height }
}

function clearOf(footprint: Rect, avoid: readonly (Rect | null)[], viewport: Viewport): boolean {
  if (footprint.left < EDGE || footprint.top < EDGE) return false
  if (right(footprint) > viewport.width - EDGE || bottom(footprint) > viewport.height - EDGE) return false
  return avoid.every((rect) => !rect || !rectsOverlap(footprint, rect))
}

/**
 * Where a crew cursor stops to shake its head at a rejected guess. It must stay out of the answer
 * form (timer, field, Enter) and the no-echo line: first choice is the left margin beside the
 * timer, then just below the form. Null means there is no safe spot, so the caller keeps the
 * in-lane reaction instead.
 */
export function chooseNoEchoStop(form: Rect, noEchoLine: Rect | null, viewport: Viewport): NoEchoStop | null {
  const avoid = [form, noEchoLine]
  const middleY = form.top + form.height / 2 - ARROW_H / 2 + 2

  if (form.left >= MIN_MARGIN_PX) {
    for (const showName of [true, false]) {
      const width = cursorFootprint({ x: 0, y: 0 }, showName).width
      const point = { x: form.left - GAP - width + 2, y: middleY }
      if (clearOf(cursorFootprint(point, showName), avoid, viewport)) return { point, showName, placement: 'margin' }
    }
  }

  for (const showName of [true, false]) {
    const width = cursorFootprint({ x: 0, y: 0 }, showName).width
    const point = { x: form.left + form.width / 2 - width / 2 + 2, y: bottom(form) + GAP + 2 }
    if (clearOf(cursorFootprint(point, showName), avoid, viewport)) return { point, showName, placement: 'below' }
  }
  return null
}

/** Liang–Barsky: does the straight segment a → b pass through the rectangle? */
export function segmentCrossesRect(a: Point, b: Point, rect: Rect): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let enter = 0
  let exit = 1
  const checks: ReadonlyArray<readonly [number, number]> = [
    [-dx, a.x - rect.left],
    [dx, right(rect) - a.x],
    [-dy, a.y - rect.top],
    [dy, bottom(rect) - a.y],
  ]
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) enter = Math.max(enter, t)
    else exit = Math.min(exit, t)
    if (enter > exit) return false
  }
  return true
}

/** Check the whole cursor and name tag along a direct flight, with room for its gesture. */
export function cursorPathCrossesRect(from: Point, to: Point, rect: Rect, showName: boolean): boolean {
  const footprint = cursorFootprint({ x: 0, y: 0 }, showName)
  const gestureGap = 4
  return segmentCrossesRect(from, to, {
    left: rect.left - right(footprint) - gestureGap,
    top: rect.top - bottom(footprint) - gestureGap,
    width: rect.width + footprint.width + 2 * gestureGap,
    height: rect.height + footprint.height + 2 * gestureGap,
  })
}

export type ErrandStart = { kind: 'borrow'; from: Point } | { kind: 'edge'; from: Point; side: 'left' | 'right' }

/**
 * Where the rare-reveal cursor sets off from. A visible roaming cursor is borrowed unless its
 * straight path to the chip would cross the verdict; otherwise a crew member enters from the
 * nearest side edge at the chip's height, switching sides if that path crosses the verdict.
 */
export function planRareErrandStart(target: Point, roamingTip: Point | null, verdict: Rect | null, viewport: Viewport): ErrandStart | null {
  const crossesVerdict = (from: Point) => verdict && cursorPathCrossesRect(from, target, verdict, viewport.width >= 640)
  if (roamingTip && !crossesVerdict(roamingTip)) {
    return { kind: 'borrow', from: roamingTip }
  }
  const edgePoint = (side: 'left' | 'right'): Point => ({ x: side === 'left' ? -24 : viewport.width + 24, y: target.y })
  const nearest: 'left' | 'right' = target.x <= viewport.width / 2 ? 'left' : 'right'
  const other = nearest === 'left' ? 'right' : 'left'
  const side = crossesVerdict(edgePoint(nearest)) ? other : nearest
  const from = edgePoint(side)
  return crossesVerdict(from) ? null : { kind: 'edge', from, side }
}
