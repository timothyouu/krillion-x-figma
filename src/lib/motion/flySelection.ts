import './motion.css'
import { prefersReducedMotion } from './reducedMotion'

/** A viewport rectangle (getBoundingClientRect coordinates). */
export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export interface FlySelectionOptions {
  duration: number
  easing?: string
  /** Lift the selection this many px above the straight path at its midpoint (a carried object). */
  lift?: number
  /** Fade the selection out over the last part of the flight instead of handing it to a real frame. */
  fadeOut?: boolean
  /** Fade the selection in over the first part of the flight. */
  fadeIn?: boolean
  delay?: number
  zIndex?: number
}

export interface Flight {
  finished: Promise<void>
  cancel: () => void
}

const HANDLE = 8
const EDGE = 2
const HANDLE_OUTSET = 3

export function toBox(rect: DOMRect | Box): Box {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

function lerpBox(a: Box, b: Box, t: number, lift = 0): Box {
  const mix = (x: number, y: number) => x + (y - x) * t
  return {
    left: mix(a.left, b.left),
    top: mix(a.top, b.top) - lift,
    width: mix(a.width, b.width),
    height: mix(a.height, b.height),
  }
}

type Part = (box: Box) => string

// Each part of the selection is its own element so the 2 px edges and 8 px handles keep their size
// while the box changes shape. Every keyframe is a transform, so the flight stays on the compositor.
const PARTS: ReadonlyArray<{ className: string; place: Part }> = [
  { className: 'fly-selection__edge fly-selection__edge--h', place: (b) => `translate(${b.left}px, ${b.top}px) scaleX(${b.width})` },
  { className: 'fly-selection__edge fly-selection__edge--h', place: (b) => `translate(${b.left}px, ${b.top + b.height - EDGE}px) scaleX(${b.width})` },
  { className: 'fly-selection__edge fly-selection__edge--v', place: (b) => `translate(${b.left}px, ${b.top}px) scaleY(${b.height})` },
  { className: 'fly-selection__edge fly-selection__edge--v', place: (b) => `translate(${b.left + b.width - EDGE}px, ${b.top}px) scaleY(${b.height})` },
  { className: 'fly-selection__handle', place: (b) => `translate(${b.left - HANDLE_OUTSET}px, ${b.top - HANDLE_OUTSET}px)` },
  { className: 'fly-selection__handle', place: (b) => `translate(${b.left + b.width + HANDLE_OUTSET - HANDLE}px, ${b.top - HANDLE_OUTSET}px)` },
  { className: 'fly-selection__handle', place: (b) => `translate(${b.left - HANDLE_OUTSET}px, ${b.top + b.height + HANDLE_OUTSET - HANDLE}px)` },
  { className: 'fly-selection__handle', place: (b) => `translate(${b.left + b.width + HANDLE_OUTSET - HANDLE}px, ${b.top + b.height + HANDLE_OUTSET - HANDLE}px)` },
]

const DONE: Flight = { finished: Promise.resolve(), cancel: () => {} }

/**
 * Figma's blue selection box (2 px frame, four square handles) travelling from one rectangle to
 * another in a fixed overlay. Use it to hand a selection from one object to the next. Reduced
 * motion, hidden tabs, and browsers without WAAPI skip the flight and resolve at once.
 */
export function flySelection(from: Box, to: Box, options: FlySelectionOptions): Flight {
  if (prefersReducedMotion() || typeof document === 'undefined' || document.hidden) return DONE
  const root = document.createElement('div')
  root.className = 'fly-selection'
  root.setAttribute('aria-hidden', 'true')
  if (options.zIndex !== undefined) root.style.zIndex = String(options.zIndex)
  if (typeof root.animate !== 'function') return DONE

  const lift = options.lift ?? 0
  const middle = lerpBox(from, to, 0.45, lift)
  const timing: KeyframeAnimationOptions = {
    duration: options.duration,
    delay: options.delay ?? 0,
    easing: options.easing ?? 'cubic-bezier(0.22, 0.8, 0.3, 1)',
    fill: 'both',
  }

  const animations: Animation[] = PARTS.map(({ className, place }) => {
    const part = document.createElement('span')
    part.className = className
    part.style.transform = place(to)
    root.appendChild(part)
    const frames: Keyframe[] = lift
      ? [{ transform: place(from) }, { transform: place(middle), offset: 0.45 }, { transform: place(to) }]
      : [{ transform: place(from) }, { transform: place(to) }]
    return part.animate(frames, timing)
  })

  if (options.fadeOut || options.fadeIn) {
    const frames: Keyframe[] = [
      { opacity: options.fadeIn ? 0 : 1 },
      { opacity: 1, offset: options.fadeIn ? 0.2 : 0.55 },
      { opacity: options.fadeOut ? 0 : 1 },
    ]
    animations.push(root.animate(frames, { ...timing, easing: 'linear' }))
  }

  document.body.appendChild(root)
  let settled = false
  const cleanup = () => {
    if (settled) return
    settled = true
    root.remove()
  }
  const finished = Promise.all(animations.map((animation) => animation.finished))
    .then(() => undefined, () => undefined)
    .finally(cleanup)

  return {
    finished,
    cancel: () => {
      animations.forEach((animation) => animation.cancel())
      cleanup()
    },
  }
}
