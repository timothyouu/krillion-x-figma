import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import '../features/dive/play-motion.css'
import { MEASURE_FADE_MS, MEASURE_HOLD_MS, measureLabel, measureLifetimeMs } from '../features/dive/depthMeasure'
import { FALL_CURVE } from '../features/dive/diveMotion'
import { supportedEasing } from '../lib/motion/easing'
import { canAnimate, prefersReducedMotion } from '../lib/motion/reducedMotion'

export interface DepthMeasureCue {
  /** Changes per scored round so the measurement draws once per landing. */
  id: string
  /** This round's depth: the distance between the previous depth and the new one. */
  depthPx: number
  /** The landing time, shared with the ruler settle and the chip's fall. */
  fallMs: number
}

interface DepthMeasureProps {
  variant: 'ruler' | 'hud'
  depthPx: number
  fallMs: number
  /** Ruler variant: where the bracket sits beside the strip. */
  style?: CSSProperties
}

const LABEL_IN_MS = 120

function part(root: HTMLElement, name: string): HTMLElement | null {
  return root.querySelector<HTMLElement>('.depth-measure__' + name)
}

/** Draw with the fall (skipped in reduced motion), label at landing, hold, then fade. */
function runMeasureMotion(root: HTMLElement, variant: DepthMeasureProps['variant'], fallMs: number): Animation[] {
  const animations: Animation[] = []
  const line = part(root, 'line')
  const end = part(root, 'tick--end')
  const label = part(root, 'label')
  if (fallMs > 0) {
    const easing = supportedEasing(FALL_CURVE, 'cubic-bezier(0.45, 0, 0.2, 1)')
    const span = variant === 'ruler' ? root.offsetHeight : root.offsetWidth
    const grow = variant === 'ruler' ? 'scaleY(0)' : 'scaleX(0)'
    const tipStart = variant === 'ruler' ? `translateY(${span}px)` : `translateX(${-span}px)`
    if (line) animations.push(line.animate([{ transform: grow }, { transform: 'none' }], { duration: fallMs, easing, fill: 'backwards' }))
    if (end) animations.push(end.animate([{ transform: tipStart }, { transform: 'none' }], { duration: fallMs, easing, fill: 'backwards' }))
  }
  if (label) {
    animations.push(label.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LABEL_IN_MS, delay: fallMs, easing: 'ease-out', fill: 'backwards' }))
  }
  animations.push(root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MEASURE_FADE_MS, delay: fallMs + MEASURE_HOLD_MS, easing: 'ease-in', fill: 'forwards' }))
  return animations
}

/**
 * Figma's blue measurement for a scored answer: it draws from the previous depth to the new one in
 * step with the ruler, reads "+N px" at landing, holds, and fades. Decorative; the verdict and the
 * HUD already announce the depth.
 */
export function DepthMeasure({ variant, depthPx, fallMs, style }: DepthMeasureProps) {
  const root = useRef<HTMLDivElement>(null)
  const [done, setDone] = useState(false)
  const [short] = useState(() => variant === 'hud' && typeof window !== 'undefined' && window.innerWidth < 400)

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const reduced = prefersReducedMotion()
    const timer = window.setTimeout(() => setDone(true), measureLifetimeMs(fallMs, reduced))
    const animations = canAnimate(element) ? runMeasureMotion(element, variant, reduced ? 0 : fallMs) : []
    return () => {
      window.clearTimeout(timer)
      animations.forEach((animation) => animation.cancel())
    }
  }, [variant, fallMs])

  if (done) return null
  return (
    <div ref={root} className={'depth-measure depth-measure--' + variant} style={style} aria-hidden="true" data-testid="depth-measure">
      <span className="depth-measure__line" />
      <span className="depth-measure__tick depth-measure__tick--start" />
      <span className="depth-measure__tick depth-measure__tick--end" />
      <span className="depth-measure__label">{measureLabel(depthPx, short)}</span>
    </div>
  )
}
