import { canAnimate, prefersReducedMotion } from '../../lib/motion/reducedMotion'

/** Same curve as the board pan (.dive-canvas --board-pan-curve), so the frame leaves with the grid. */
export const BOARD_PAN_CURVE = 'cubic-bezier(0.42, 0.08, 0.48, 0.94)'

// Hold these properties at their live values so the departing frame keeps its pose.
const FROZEN_PROPERTIES = [
  'transform',
  'translate',
  'scale',
  'rotate',
  'opacity',
  'filter',
  'clip-path',
  'visibility',
  'background-color',
] as const

/** How far the frame travels: the board art's own pass distance (126dvh + 140px), or further for a tall frame. */
export function panExitDistance(rectBottom: number, viewportHeight: number): number {
  return Math.max(rectBottom + 40, viewportHeight * 1.26 + 140)
}

function captureAnimatedStyles(source: HTMLElement): () => void {
  const animated = new Set<HTMLElement | SVGElement>()
  // A single document query avoids repeated style flushes from getAnimations() on each node.
  if (typeof document.getAnimations === 'function') {
    for (const { effect } of document.getAnimations()) {
      if (!effect || !('target' in effect)) continue
      const target = effect.target
      if ((target instanceof HTMLElement || target instanceof SVGElement) && source.contains(target)) {
        animated.add(target)
      }
    }
  } else {
    for (const element of [source, ...source.querySelectorAll<HTMLElement | SVGElement>('*')]) {
      if (element.getAnimations?.().length) animated.add(element)
    }
  }

  const snapshots = Array.from(animated, (element) => {
    const computed = getComputedStyle(element)
    const styles = FROZEN_PROPERTIES.map((property) => [property, computed.getPropertyValue(property)] as const)
    return { element, styles }
  })
  return () => {
    for (const { element, styles } of snapshots) {
      for (const [property, value] of styles) element.style.setProperty(property, value)
    }
  }
}

const IDENTITY_ATTRIBUTES = ['id', 'aria-labelledby', 'aria-live', 'role']
const IDENTITY_SELECTOR = IDENTITY_ATTRIBUTES.map((attribute) => '[' + attribute + ']').join(',')

function stripIdentity(frame: HTMLElement): void {
  for (const element of [frame, ...frame.querySelectorAll(IDENTITY_SELECTOR)]) {
    for (const attribute of IDENTITY_ATTRIBUTES) element.removeAttribute(attribute)
  }
}

function buildReleasedSelection(frame: DOMRect, outer: DOMRect): HTMLDivElement {
  const selection = document.createElement('div')
  selection.className = 'dive-pan-clone__selection'
  selection.style.left = frame.left - outer.left + 'px'
  selection.style.top = frame.top - outer.top + 'px'
  selection.style.width = frame.width + 'px'
  selection.style.height = frame.height + 'px'
  for (const corner of ['tl', 'tr', 'bl', 'br']) {
    const handle = document.createElement('span')
    handle.className = 'dive-pan-clone__handle dive-pan-clone__handle--' + corner
    selection.appendChild(handle)
  }
  return selection
}

interface PanPose {
  rect: DOMRect
  selection?: DOMRect
  distance: number
  restorePose: () => void
}

export function capturePanPose(source: HTMLElement, viewportHeight: number): PanPose | null {
  if (prefersReducedMotion() || document.hidden || !canAnimate(source)) return null
  const rect = source.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  return {
    rect,
    selection: source.querySelector<HTMLElement>('[data-pan-select]')?.getBoundingClientRect(),
    distance: panExitDistance(rect.bottom, viewportHeight),
    restorePose: captureAnimatedStyles(source),
  }
}

/** Leave the existing reveal in the tree and take its box out of flow while it departs. */
export function animatePanFrame(source: HTMLElement, pose: PanPose, durationMs: number, done: () => void): () => void {
  const { rect, selection, distance, restorePose } = pose
  restorePose()
  stripIdentity(source)
  source.classList.add('dive-pan-clone', 'dive-pan-clone__content')
  source.setAttribute('aria-hidden', 'true')
  source.setAttribute('inert', '')
  source.style.width = rect.width + 'px'
  source.style.height = rect.height + 'px'

  const release = selection ? buildReleasedSelection(selection, rect) : null
  if (release) source.appendChild(release)

  const animation = source.animate(
    [
      { transform: `translate3d(${rect.left}px, ${rect.top}px, 0)` },
      { transform: `translate3d(${rect.left}px, ${rect.top - distance}px, 0)` },
    ],
    { duration: durationMs, easing: BOARD_PAN_CURVE, fill: 'both' },
  )

  let cancelled = false
  const finish = () => {
    if (!cancelled) done()
  }
  animation.finished.then(finish, finish)
  return () => {
    cancelled = true
    animation.cancel()
    release?.remove()
  }
}
