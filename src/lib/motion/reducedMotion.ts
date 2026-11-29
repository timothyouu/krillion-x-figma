/** Read at the moment an animation starts. CSS keyframes are already stripped by index.css in
 *  reduced motion; Web Animations API calls are not, so every WAAPI caller checks this first. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
}

/** WAAPI is missing in jsdom and very old browsers. */
export function canAnimate(element: Element | null | undefined): element is HTMLElement {
  return element instanceof HTMLElement && typeof element.animate === 'function'
}
