import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { CREW } from '../../lib/crew'
import { nearestRoamingCursor, runCursorErrand } from '../../lib/motion/cursorErrand'
import { prefersReducedMotion } from '../../lib/motion/reducedMotion'
import { chooseNoEchoStop, cursorPathCrossesRect, planRareErrandStart, type Point } from './errandPlan'

/** The crew cursor flies in once the chip has landed and the tier stamp has pressed. */
export const RARE_ERRAND_AFTER_LAND_MS = 260
const RARE_TRAVEL_MS = 420
const RARE_DWELL_MS = 200
const NO_ECHO_TRAVEL_MS = 380
const NO_ECHO_DWELL_MS = 120

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight }
}

function crewFor(seed: number) {
  return CREW[Math.abs(seed) % CREW.length] ?? { name: 'Crew', color: '#5238a2' }
}

/**
 * Rare reveal: after landing, a nearby crew cursor flies to the chip's top-right corner and presses
 * a small tier stamp onto it (the stamp is pre-rendered in the chip and shown by `data-stamped`).
 * Reduced motion shows the stamp straight away. Cancelled when the reveal unmounts.
 */
export function useRareStampErrand(
  chip: RefObject<HTMLElement | null>,
  stamp: RefObject<HTMLElement | null>,
  active: boolean,
  landMs: number,
  seed: number,
): void {
  useEffect(() => {
    const stampElement = stamp.current
    if (!active || !stampElement) return
    const press = () => stampElement.setAttribute('data-stamped', '')
    if (prefersReducedMotion()) {
      press()
      return
    }
    let cancelErrand: () => void = () => {}
    const timer = window.setTimeout(() => {
      const chipElement = chip.current
      if (!chipElement) return press()
      const rect = chipElement.getBoundingClientRect()
      const target: Point = { x: rect.right + 2, y: rect.top - 1 }
      const hit = nearestRoamingCursor(target)
      const verdict = chipElement.closest('section')?.querySelector('.reveal-verdict')?.getBoundingClientRect() ?? null
      const start = planRareErrandStart(target, hit?.tip ?? null, verdict, viewport())
      if (!start) return press()
      const borrowed = start.kind === 'borrow' && hit
      cancelErrand = runCursorErrand({
        person: borrowed ? hit.person : crewFor(seed),
        borrow: borrowed ? hit.element : null,
        from: start.from,
        to: target,
        travelMs: RARE_TRAVEL_MS,
        dwellMs: RARE_DWELL_MS,
        gesture: 'press',
        straight: true,
        showName: window.innerWidth >= 640,
        onArrive: press,
      })
    }, landMs + RARE_ERRAND_AFTER_LAND_MS)
    return () => {
      window.clearTimeout(timer)
      cancelErrand()
    }
  }, [chip, stamp, active, landMs, seed])
}

/**
 * No echo: a crew cursor leans toward the answer box, shakes once, and leaves. It stops beside the
 * timer when the left margin allows, else just below the form. Returns true while this rejection is
 * handled by the errand, so the caller can drop the in-lane reaction; false means there was no safe
 * spot (or reduced motion), and the in-lane reaction stays.
 */
export function useNoEchoErrand(area: RefObject<HTMLElement | null>, reactionId: string | null, seed: number): boolean {
  const [handled, setHandled] = useState<string | null>(null)

  // Layout effect: the in-lane reaction is dropped before the first paint of this rejection.
  useLayoutEffect(() => {
    const container = area.current
    if (!reactionId || !container || prefersReducedMotion() || document.hidden) return
    const form = container.querySelector('form')?.getBoundingClientRect()
    if (!form) return
    const line = container.firstElementChild?.getBoundingClientRect() ?? null
    const stop = chooseNoEchoStop(form, line, viewport())
    if (!stop) return
    // Borrow a roaming cursor only if its flight stays off the prompt, feedback line and answer
    // form. Otherwise try entering level with the stop from the nearest side edge.
    const prompt = document.getElementById('prompt-text')?.closest('section')?.getBoundingClientRect() ?? null
    const guarded = [form, line, prompt].filter((rect): rect is DOMRect => rect !== null)
    const nearest = nearestRoamingCursor(stop.point)
    const crossesContent = (from: Point) => guarded.some((rect) => cursorPathCrossesRect(from, stop.point, rect, stop.showName))
    const hit = nearest && !crossesContent(nearest.tip) ? nearest : null
    const edgeX = stop.point.x < window.innerWidth / 2 ? -24 : window.innerWidth + 24
    const from = hit?.tip ?? { x: edgeX, y: stop.point.y }
    if (crossesContent(from)) return
    setHandled(reactionId)
    const cancel = runCursorErrand({
      person: hit?.person ?? crewFor(seed),
      borrow: hit?.element ?? null,
      from,
      to: stop.point,
      travelMs: NO_ECHO_TRAVEL_MS,
      dwellMs: NO_ECHO_DWELL_MS,
      gesture: 'shake',
      straight: true,
      showName: stop.showName,
    })
    return cancel
  }, [area, reactionId, seed])

  return reactionId !== null && handled === reactionId
}
