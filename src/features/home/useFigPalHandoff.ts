import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { flySelection, toBox, type Box } from '../../lib/motion/flySelection'
import { canAnimate, prefersReducedMotion } from '../../lib/motion/reducedMotion'
import './home-motion.css'

const DURATION = 400
const EASING = 'cubic-bezier(0.22, 0.8, 0.3, 1)'
const LIFT = 14
const TILT = -3
const MIDPOINT = 0.45
/** Class on the FigPal image the handoff lands on (the preview art and the Change FigPal avatar). */
export const HANDOFF_ART_CLASS = 'home-figpal-art'
const XL_QUERY = '(min-width: 1280px)'

interface Captured {
  /** The tile's FigPal art. */
  art: Box
  /** The tile's selection frame. */
  frame: Box
  src: string
}

function captureTile(slug: string | null): Captured | null {
  const selector = slug ? `[data-figpal-tile="${CSS.escape(slug)}"]` : '[data-figpal-tile][aria-checked="true"]'
  const tile = document.querySelector<HTMLElement>(selector)
  const frame = tile?.querySelector<HTMLElement>('[data-figpal-frame]')
  const image = frame?.querySelector('img')
  if (!frame || !image) return null
  const art = image.getBoundingClientRect()
  if (!art.width) return null
  const outline = frame.closest('.selection-box') ?? frame
  return { art: toBox(art), frame: toBox(outline.getBoundingClientRect()), src: image.currentSrc || image.src }
}

function lerp(a: Box, b: Box, t: number): Box {
  const mix = (x: number, y: number) => x + (y - x) * t
  return { left: mix(a.left, b.left), top: mix(a.top, b.top), width: mix(a.width, b.width), height: mix(a.height, b.height) }
}

/** Ghost is sized to `base` with a centered origin; this places and scales it over `box`. */
function placeGhost(box: Box, base: Box, lift = 0, tilt = 0): string {
  const x = box.left + box.width / 2 - base.width / 2
  const y = box.top + box.height / 2 - base.height / 2 - lift
  return `translate(${x}px, ${y}px) scale(${box.width / base.width}) rotate(${tilt}deg)`
}

function buildGhost(from: Captured): { root: HTMLDivElement; shadow: HTMLSpanElement } {
  const root = document.createElement('div')
  root.className = 'home-handoff-ghost'
  root.setAttribute('aria-hidden', 'true')
  root.style.width = `${from.art.width}px`
  root.style.height = `${from.art.height}px`
  root.style.transform = placeGhost(from.art, from.art)
  const shadow = document.createElement('span')
  shadow.className = 'home-handoff-ghost__shadow'
  const image = document.createElement('img')
  image.src = from.src
  image.alt = ''
  image.draggable = false
  root.append(shadow, image)
  return { root, shadow }
}

/** Reduced motion: no travel. The new FigPal fades in where it lives. */
function fadeInPlace(art: HTMLElement): () => void {
  if (!canAnimate(art)) return () => {}
  const fade = art.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
  return () => fade.cancel()
}

/** Lifts the tile's FigPal, carries it (and its selection) into `art`, and snaps it into place. */
function flyIntoArt(from: Captured, art: HTMLElement): () => void {
  if (prefersReducedMotion()) return fadeInPlace(art)
  if (document.hidden || !canAnimate(art)) return () => {}
  const to = toBox(art.getBoundingClientRect())
  if (!to.width) return () => {}

  const { root, shadow } = buildGhost(from)
  const middle = lerp(from.art, to, MIDPOINT)
  const timing: KeyframeAnimationOptions = { duration: DURATION, easing: EASING, fill: 'both' }
  art.style.opacity = '0'
  document.body.appendChild(root)
  const travel = root.animate([
    { transform: placeGhost(from.art, from.art) },
    { transform: placeGhost(middle, from.art, LIFT, TILT), offset: MIDPOINT },
    { transform: placeGhost(to, from.art) },
  ], timing)
  const lift = shadow.animate([
    { opacity: 0.2, transform: 'scale(0.8)' },
    { opacity: 0.6, transform: 'scale(1.25)', offset: MIDPOINT },
    { opacity: 0, transform: 'scale(1)' },
  ], { ...timing, easing: 'linear' })
  const selection = flySelection(from.frame, to, { duration: DURATION, easing: EASING, lift: LIFT, zIndex: 46 })

  let snap: Animation | null = null
  let done = false
  const settle = () => {
    if (done) return
    done = true
    root.remove()
    art.style.opacity = ''
  }
  travel.finished.then(() => {
    if (done) return
    settle()
    // Contact: a small press as the FigPal lands in the preview.
    snap = art.animate([{ transform: 'scale(0.96)' }, { transform: 'scale(1)' }], { duration: 180, easing: EASING })
  }, () => {})

  return () => {
    travel.cancel()
    lift.cancel()
    selection.cancel()
    snap?.cancel()
    settle()
  }
}

interface HandoffOptions {
  stageRef: RefObject<HTMLElement | null>
  figpal: string
  pickerOpen: boolean
}

export interface FigPalHandoff {
  /** Call before committing a new selection from the picker. */
  beforeSelect: (slug: string) => void
  /** Call before the picker closes. */
  beforeClose: () => void
}

/**
 * The FigPal handoff on Home. On xl the preview is beside the picker, so each selection flies from
 * its tile into the preview. Below xl the preview is hidden while picking, so the selected tile
 * flies into the Change FigPal avatar once the picker closes.
 */
export function useFigPalHandoff({ stageRef, figpal, pickerOpen }: HandoffOptions): FigPalHandoff {
  const pending = useRef<Captured | null>(null)
  const cancelFlight = useRef<() => void>(() => {})

  const findArt = useCallback((): HTMLElement | null => {
    const art = stageRef.current?.querySelector<HTMLElement>(`.${HANDOFF_ART_CLASS}`) ?? null
    return art && art.getBoundingClientRect().width > 0 ? art : null
  }, [stageRef])

  const beforeSelect = useCallback((slug: string) => {
    cancelFlight.current()
    cancelFlight.current = () => {}
    // Below xl the preview is out of view while picking; the close handoff covers it.
    const visible = slug !== figpal && window.matchMedia?.(XL_QUERY).matches && findArt()
    pending.current = visible ? captureTile(slug) : null
  }, [figpal, findArt])

  const beforeClose = useCallback(() => {
    cancelFlight.current()
    cancelFlight.current = () => {}
    pending.current = window.matchMedia?.(XL_QUERY).matches ? null : captureTile(null)
  }, [])

  // Layout effect: hide the real art before the browser paints the new FigPal in place.
  useLayoutEffect(() => {
    const from = pending.current
    if (!from) return
    pending.current = null
    const art = findArt()
    if (art) cancelFlight.current = flyIntoArt(from, art)
  }, [figpal, pickerOpen, findArt])

  useEffect(() => () => cancelFlight.current(), [])

  return { beforeSelect, beforeClose }
}
