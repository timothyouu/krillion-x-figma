import { formatDepth } from '../../lib/tiers'

/** The depth ruler draws a tick every 22 px for each 100 px of board depth. */
export const RULER_STEP_PX = 22
export const RULER_UNITS_PER_STEP = 100

/** How long the measurement stays up after landing, then how long it takes to fade. */
export const MEASURE_HOLD_MS = 900
export const MEASURE_FADE_MS = 220

export interface RulerBracket {
  /** Top of the bracket, in px from the top of the ruler strip. */
  top: number
  height: number
  /** True when the full span would run past the top of the strip and was cut short. */
  clipped: boolean
}

/**
 * The bracket beside the desktop ruler runs from the fixed YOU guide up to where the previous
 * depth mark settles once the ruler has slid up by this round's depth.
 */
export function rulerBracket(depthPx: number, guideY: number, minTop = 8): RulerBracket | null {
  if (!(depthPx > 0) || !(guideY > minTop)) return null
  const span = (depthPx / RULER_UNITS_PER_STEP) * RULER_STEP_PX
  const top = Math.max(minTop, guideY - span)
  return { top, height: guideY - top, clipped: guideY - span < minTop }
}

/** "+600 px", or "+600" where the HUD has little room (320–399 px wide screens). */
export function measureLabel(depthPx: number, short: boolean): string {
  const depth = formatDepth(depthPx)
  return '+' + (short ? depth.replace(/ px$/, '') : depth)
}

/** Total lifetime of a measurement: the fall, the hold after landing, and the fade. */
export function measureLifetimeMs(fallMs: number, reducedMotion: boolean): number {
  return (reducedMotion ? 0 : Math.max(0, fallMs)) + MEASURE_HOLD_MS + MEASURE_FADE_MS
}
