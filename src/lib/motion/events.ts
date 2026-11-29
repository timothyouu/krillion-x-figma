import type { Point } from './cursorErrand'

/** Fired on `window` by CanvasPlayerCursor at the moment of a real high-five contact. */
export const HIGH_FIVE_EVENT = 'figillion:high-five'

export interface HighFiveDetail {
  /** The roaming crew cursor that was high-fived. */
  partner: HTMLElement
  /** Contact point, viewport coordinates. */
  at: Point
}

export function announceHighFive(detail: HighFiveDetail): void {
  window.dispatchEvent(new CustomEvent<HighFiveDetail>(HIGH_FIVE_EVENT, { detail }))
}

export function onHighFive(listener: (detail: HighFiveDetail) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<HighFiveDetail>).detail)
  window.addEventListener(HIGH_FIVE_EVENT, handler)
  return () => window.removeEventListener(HIGH_FIVE_EVENT, handler)
}
