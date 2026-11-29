import './motion.css'
import { prefersReducedMotion } from './reducedMotion'

export interface Point {
  x: number
  y: number
}

export interface ErrandPerson {
  name: string
  color: string
}

export interface RoamingCursorHit {
  element: HTMLElement
  /** The arrow tip, in viewport coordinates. */
  tip: Point
  person: ErrandPerson
  distance: number
}

const ROAMING = '.canvas-cursors__cursor'

function visibleThroughAncestors(element: HTMLElement): boolean {
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  }
  for (let node: HTMLElement | null = element.parentElement; node; node = node.parentElement) {
    if (Number(getComputedStyle(node).opacity) < 0.4) return false
  }
  return true
}

/** The visible roaming crew cursor nearest to a point, read from the live canvas. */
export function nearestRoamingCursor(point: Point, maxDistance = Infinity): RoamingCursorHit | null {
  if (typeof document === 'undefined') return null
  let best: RoamingCursorHit | null = null
  for (const element of document.querySelectorAll<HTMLElement>(ROAMING)) {
    if (element.hasAttribute('data-on-errand') || element.hasAttribute('data-high-five')) continue
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    const style = getComputedStyle(element)
    if (Number(style.opacity) < 0.4 || style.visibility === 'hidden') continue
    // A lane stepped aside (opacity 0 on an ancestor) hides its cursor without touching the cursor's own style.
    if (!visibleThroughAncestors(element)) continue
    const tip = { x: rect.left + 2, y: rect.top + 2 }
    const distance = Math.hypot(point.x - tip.x, point.y - tip.y)
    if (distance > maxDistance || distance >= (best?.distance ?? Infinity)) continue
    const name = element.querySelector('.canvas-cursors__name')?.textContent?.trim() || 'Crew'
    best = { element, tip, distance, person: { name, color: element.style.color || '#5238a2' } }
  }
  return best
}

export type ErrandGesture = 'press' | 'shake' | 'pin'

export interface CursorErrandOptions {
  person: ErrandPerson
  from: Point
  to: Point
  /** Where the cursor leaves to. Defaults to `from`. */
  returnTo?: Point
  /** The roaming cursor this errand borrows; it is hidden until the errand returns. */
  borrow?: HTMLElement | null
  travelMs?: number
  dwellMs?: number
  gesture?: ErrandGesture
  /** Called when the cursor reaches `to` and makes contact (or immediately in reduced motion). */
  onArrive?: () => void
  /** Called once the cursor has left and been removed, or after a cancel. */
  onDone?: () => void
  showName?: boolean
  /** Use the direct segment when the caller has checked it against nearby content. */
  straight?: boolean
}

const ARROW_PATH = 'M2 1.5 18 13l-7.6.5L7 20 2 1.5Z'
const SVG_NS = 'http://www.w3.org/2000/svg'

function buildCursor(person: ErrandPerson, showName: boolean): { root: HTMLDivElement; pose: HTMLDivElement } {
  const root = document.createElement('div')
  root.className = 'cursor-errand'
  root.setAttribute('aria-hidden', 'true')
  root.style.color = person.color
  root.style.setProperty('--cursor-color', person.color)
  const pose = document.createElement('div')
  pose.className = 'cursor-errand__pose'
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', '20')
  svg.setAttribute('height', '22')
  svg.setAttribute('viewBox', '0 0 20 22')
  svg.setAttribute('fill', 'none')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', ARROW_PATH)
  path.setAttribute('fill', 'currentColor')
  path.setAttribute('stroke', 'white')
  path.setAttribute('stroke-width', '1.4')
  path.setAttribute('stroke-linejoin', 'round')
  svg.appendChild(path)
  pose.appendChild(svg)
  if (showName) {
    const name = document.createElement('span')
    name.className = 'cursor-errand__name'
    name.textContent = person.name
    pose.appendChild(name)
  }
  root.appendChild(pose)
  return { root, pose }
}

const at = (point: Point) => `translate3d(${point.x - 2}px, ${point.y - 2}px, 0)`

const GESTURES: Record<ErrandGesture, { frames: Keyframe[]; duration: number }> = {
  // Stamp tool: the arrow pushes down onto the canvas and springs back.
  press: {
    frames: [
      { transform: 'none' },
      { transform: 'translate(1px, 4px) scale(0.9)', offset: 0.42 },
      { transform: 'none' },
    ],
    duration: 220,
  },
  // No echo: lean in, one shake, done.
  shake: {
    frames: [
      { transform: 'none' },
      { transform: 'rotate(-9deg)', offset: 0.22 },
      { transform: 'translateX(-5px) rotate(-9deg)', offset: 0.44 },
      { transform: 'translateX(4px) rotate(-6deg)', offset: 0.66 },
      { transform: 'translateX(-1px) rotate(-3deg)', offset: 0.84 },
      { transform: 'none' },
    ],
    duration: 340,
  },
  // Pinning something: a short tap.
  pin: {
    frames: [
      { transform: 'none' },
      { transform: 'translateY(3px) scale(0.94)', offset: 0.5 },
      { transform: 'none' },
    ],
    duration: 180,
  },
}

/**
 * A crew cursor leaves its lane, flies to a spot on the board, does one gesture, and goes back.
 * The roaming cursor it borrows hides while it is away, so it reads as the same person. Reduced
 * motion and hidden tabs skip the flight: `onArrive` and `onDone` run straight away so callers
 * still show their result. Returns a cancel function that is safe to call more than once.
 */
export function runCursorErrand(options: CursorErrandOptions): () => void {
  const { person, from, to, borrow = null, gesture = 'press', showName = true } = options
  const travelMs = options.travelMs ?? 420
  const dwellMs = options.dwellMs ?? 420
  const returnTo = options.returnTo ?? from

  if (prefersReducedMotion() || typeof document === 'undefined' || document.hidden) {
    options.onArrive?.()
    options.onDone?.()
    return () => {}
  }

  const { root, pose } = buildCursor(person, showName)
  if (typeof root.animate !== 'function') {
    options.onArrive?.()
    options.onDone?.()
    return () => {}
  }

  root.style.transform = at(from)
  document.body.appendChild(root)
  borrow?.setAttribute('data-on-errand', '')

  let cancelled = false
  let finished = false
  const running = new Set<Animation>()
  const track = (animation: Animation) => {
    running.add(animation)
    animation.finished.then(() => running.delete(animation), () => running.delete(animation))
    return animation.finished
  }

  const finish = () => {
    if (finished) return
    finished = true
    root.remove()
    borrow?.removeAttribute('data-on-errand')
    options.onDone?.()
  }

  const curve = 'cubic-bezier(0.22, 0.8, 0.3, 1)'
  const run = async () => {
    // A slight arc, like a hand moving a mouse, rather than a ruler-straight slide.
    const bend = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - Math.min(40, Math.hypot(to.x - from.x, to.y - from.y) * 0.12) }
    const flight: Keyframe[] = [{ transform: at(from), opacity: 1 }]
    if (!options.straight) flight.push({ transform: at(bend), offset: 0.5 })
    flight.push({ transform: at(to), opacity: 1 })
    await track(root.animate(
      flight,
      { duration: travelMs, easing: curve, fill: 'forwards' },
    ))
    if (cancelled) return
    const move = GESTURES[gesture]
    const contact = track(pose.animate(move.frames, { duration: move.duration, easing: 'ease-out' }))
    window.setTimeout(() => { if (!cancelled) options.onArrive?.() }, Math.round(move.duration * 0.42))
    await contact
    if (cancelled) return
    await new Promise((resolve) => window.setTimeout(resolve, dwellMs))
    if (cancelled) return
    await track(root.animate(
      [{ transform: at(to), opacity: 1 }, { transform: at(returnTo), opacity: 0.9, offset: 0.8 }, { transform: at(returnTo), opacity: 0 }],
      { duration: Math.round(travelMs * 0.85), easing: 'cubic-bezier(0.5, 0, 0.3, 1)', fill: 'forwards' },
    ))
    finish()
  }

  run().catch(finish)

  return () => {
    if (cancelled) return
    cancelled = true
    running.forEach((animation) => animation.cancel())
    finish()
  }
}
