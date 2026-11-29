import { memo, useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Nametag } from '../../components/Nametag'
import { Stamp } from '../../components/Stamp'
import { prefersReducedMotion } from '../../lib/motion/reducedMotion'
import './home-motion.css'
import { STICKER_SIZE, TRAY_KINDS, type HomeSticker, type StickerBoard, type TrayKind } from './useStickerBoard'

const KIND_LABEL: Record<TrayKind, string> = {
  star: 'star',
  heart: 'heart',
  'thumbs-up': 'thumbs up',
  'plus-one': 'plus one',
  question: 'question mark',
}

/** Same list CanvasPlayerCursor treats as controls: an armed tap on one of these is not a placement. */
const CONTROL = 'button, a, input, textarea, select, label, [contenteditable], [role="button"], [role="radio"]'
const DRAG_THRESHOLD = 4
/** A touch that moves further than this is a scroll, not a placement tap. */
const TAP_SLOP = 10
const RETURN_MS = 220

/** Placed stamps: decorative, out of the accessibility tree, never in the way of the pointer. */
export const StickerLayer = memo(function StickerLayer({ stickers, hidden }: { stickers: readonly HomeSticker[]; hidden: boolean }) {
  if (stickers.length === 0) return null
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 z-[12] ${hidden ? 'hidden' : ''}`}>
      {stickers.map((sticker) => (
        <span key={sticker.id} className="home-sticker" style={{ left: `${sticker.fx * 100}%`, top: `${sticker.fy * 100}%` }}>
          <Stamp kind={sticker.kind} size={STICKER_SIZE} rotate={sticker.rotate} />
        </span>
      ))}
    </div>
  )
})

interface Drag {
  kind: TrayKind
  pointerId: number
  start: { x: number; y: number }
  source: HTMLElement
  active: boolean
}

interface Ghost {
  kind: TrayKind
  x: number
  y: number
}

const ghostTransform = (x: number, y: number): string => `translate3d(${x - STICKER_SIZE / 2}px, ${y - STICKER_SIZE / 2}px, 0)`

function centerOf(element: Element): { x: number; y: number } {
  const box = element.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

/**
 * FigJam-style stamp toolbar. Mouse and pen drag a stamp onto the board; a tap (or a click without
 * a drag) arms a stamp for the next tap on open board; Enter or Space drops one in the next free
 * margin slot.
 */
export const StickerTray = memo(function StickerTray({ board }: { board: StickerBoard }) {
  const { placeAt, placeInNextSlot, clear, stickers } = board
  const trayRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const pointRef = useRef({ x: 0, y: 0 })
  const frameRef = useRef(0)
  const suppressClickRef = useRef(false)
  const returnRef = useRef<Animation | null>(null)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [lifted, setLifted] = useState(false)
  const [armed, setArmed] = useState<TrayKind | null>(null)
  const [message, setMessage] = useState('')

  const announce = useCallback((text: string) => {
    // Clear first so the same message twice in a row is still read out.
    setMessage('')
    window.requestAnimationFrame(() => setMessage(text))
  }, [])

  const endGhost = useCallback(() => {
    window.cancelAnimationFrame(frameRef.current)
    frameRef.current = 0
    returnRef.current?.cancel()
    returnRef.current = null
    setGhost(null)
    setLifted(false)
  }, [])

  /** The ghost travels back into its tray slot and fades out. */
  const returnGhost = useCallback((source: HTMLElement) => {
    const element = ghostRef.current
    if (!element || prefersReducedMotion() || typeof element.animate !== 'function') {
      endGhost()
      return
    }
    setLifted(false)
    const home = centerOf(source)
    const { x, y } = pointRef.current
    const animation = element.animate(
      [{ transform: ghostTransform(x, y), opacity: 1 }, { transform: ghostTransform(home.x, home.y), opacity: 0 }],
      { duration: RETURN_MS, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)', fill: 'forwards' },
    )
    returnRef.current = animation
    animation.finished.then(() => {
      if (returnRef.current === animation) endGhost()
    }, () => {})
  }, [endGhost])

  const followPointer = useCallback(() => {
    frameRef.current = 0
    const element = ghostRef.current
    if (element) element.style.transform = ghostTransform(pointRef.current.x, pointRef.current.y)
  }, [])

  const onWindowMove = useCallback((event: PointerEvent) => {
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    pointRef.current = { x: event.clientX, y: event.clientY }
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < DRAG_THRESHOLD) return
      drag.active = true
      suppressClickRef.current = true
      returnRef.current?.cancel()
      returnRef.current = null
      setArmed(null)
      setGhost({ kind: drag.kind, x: event.clientX, y: event.clientY })
      return
    }
    if (!frameRef.current) frameRef.current = window.requestAnimationFrame(followPointer)
  }, [followPointer])

  const stopListening = useRef<() => void>(() => {})

  const onWindowUp = useCallback((event: PointerEvent) => {
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    dragRef.current = null
    stopListening.current()
    if (!drag.active) return
    const tray = trayRef.current?.getBoundingClientRect()
    const overTray = tray !== undefined && event.clientX >= tray.left && event.clientX <= tray.right && event.clientY >= tray.top && event.clientY <= tray.bottom
    if (event.type === 'pointerup') pointRef.current = { x: event.clientX, y: event.clientY }
    if (event.type === 'pointerup' && !overTray && placeAt(drag.kind, event.clientX, event.clientY)) {
      endGhost()
      announce('Stamp placed')
      return
    }
    returnGhost(drag.source)
  }, [announce, endGhost, placeAt, returnGhost])

  // Lift on the frame after the ghost mounts, so the 120 ms pickup transition has a start state.
  useEffect(() => {
    if (!ghost) return
    const id = window.requestAnimationFrame(() => setLifted(true))
    return () => window.cancelAnimationFrame(id)
  }, [ghost])

  useEffect(() => () => {
    stopListening.current()
    window.cancelAnimationFrame(frameRef.current)
    returnRef.current?.cancel()
  }, [])

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, kind: TrayKind) {
    // Touch uses tap-then-tap; a drag on touch would fight page scrolling.
    // A drag released elsewhere never gets its click, so each new press starts unsuppressed.
    suppressClickRef.current = false
    if (event.pointerType === 'touch' || event.button !== 0) return
    stopListening.current()
    dragRef.current = { kind, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, source: event.currentTarget, active: false }
    const move = onWindowMove
    const up = onWindowUp
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    stopListening.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      stopListening.current = () => {}
    }
  }

  function onStampClick(event: ReactMouseEvent<HTMLButtonElement>, kind: TrayKind) {
    if (suppressClickRef.current && event.detail > 0) {
      suppressClickRef.current = false
      return
    }
    // detail 0: Enter, Space, or an assistive-technology click. Place it straight into a margin slot.
    if (event.detail === 0) {
      setArmed(null)
      announce(placeInNextSlot(kind) ? 'Stamp placed' : 'No room for another stamp')
      return
    }
    setArmed((current) => (current === kind ? null : kind))
  }

  // Armed: the next tap on open board places the stamp; Escape or tapping the stamp again disarms.
  useEffect(() => {
    if (!armed) return
    const onClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || trayRef.current?.contains(target) || target.closest(CONTROL)) return
      if (placeAt(armed, event.clientX, event.clientY)) {
        setArmed(null)
        announce('Stamp placed')
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setArmed(null)
    }
    // Touch: the browser's tap adjustment retargets a tap near a control (the name field, Start
    // panning) onto that control, for the touch and pointer events as well as the click. The
    // coordinates stay exact, so hit-test them: a finger that landed on open board places the stamp
    // there and the retargeted click (and focus) is cancelled. A tap on a control still works.
    let touchStart: { x: number; y: number; target: Element } | null = null
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      const under = touch && event.touches.length === 1 ? document.elementFromPoint(touch.clientX, touch.clientY) : null
      touchStart = touch && under ? { x: touch.clientX, y: touch.clientY, target: under } : null
    }
    const onTouchEnd = (event: TouchEvent) => {
      const start = touchStart
      touchStart = null
      const touch = event.changedTouches[0]
      if (!start || !touch || Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > TAP_SLOP) return
      if (trayRef.current?.contains(start.target) || start.target.closest(CONTROL)) return
      if (!placeAt(armed, start.x, start.y)) return
      event.preventDefault()
      setArmed(null)
      announce('Stamp placed')
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
    document.addEventListener('touchend', onTouchEnd, { capture: true, passive: false })
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('touchstart', onTouchStart, true)
      document.removeEventListener('touchend', onTouchEnd, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [announce, armed, placeAt])

  return (
    <div
      ref={trayRef}
      data-stamp-avoid=""
      role="group"
      aria-labelledby="home-stamps-title"
      className="relative z-20 mt-2 flex flex-col items-center gap-1 md:absolute md:bottom-6 md:left-0 md:mt-0 md:items-start"
    >
      <Nametag className="px-2! py-[3px]! text-[13px]!">
        <span id="home-stamps-title">Stamps</span>
      </Nametag>
      <div className="flex items-center gap-1 rounded-[8px] border border-line bg-paper p-1 md:flex-col xl:flex-row">
        {TRAY_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-label={`${KIND_LABEL[kind]} stamp`}
            aria-pressed={armed === kind}
            onPointerDown={(event) => startDrag(event, kind)}
            onClick={(event) => onStampClick(event, kind)}
            className="home-tray-stamp flex size-11 cursor-grab items-center justify-center rounded-[6px] outline-offset-2 hover:bg-select-ice focus-visible:outline-2 focus-visible:outline-select"
          >
            <Stamp kind={kind} size={30} />
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setArmed(null)
            clear()
            announce('Stamps cleared')
          }}
          disabled={stickers.length === 0}
          className="min-h-11 rounded-[6px] px-2 text-[13px] font-medium text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-select disabled:cursor-default disabled:text-mute"
        >
          Clear
        </button>
      </div>
      <p className="min-h-4 text-[12px] text-ink-soft" aria-hidden={armed ? undefined : true}>
        {armed ? 'Tap the board to place' : ''}
      </p>
      <p className="sr-only" aria-live="polite">{message}</p>
      {ghost
        ? createPortal(
            <div ref={ghostRef} aria-hidden="true" className="home-sticker-ghost" style={{ transform: ghostTransform(ghost.x, ghost.y) }}>
              <div className="home-sticker-ghost__art" data-lifted={lifted ? '' : undefined}>
                <Stamp kind={ghost.kind} size={STICKER_SIZE} />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
})
