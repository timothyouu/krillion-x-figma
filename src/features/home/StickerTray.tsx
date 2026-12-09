import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Stamp } from '../../components/Stamp'
import { prefersReducedMotion } from '../../lib/motion/reducedMotion'
import { playSound } from '../../lib/sound'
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
const GROW_DELAY_MS = 120
const GROW_MS = 430
const MAX_STAMP_SIZE = 76

function stampSize(heldMs: number): number {
  const progress = Math.min(1, Math.max(0, heldMs - GROW_DELAY_MS) / GROW_MS)
  return Math.round(STICKER_SIZE + (MAX_STAMP_SIZE - STICKER_SIZE) * progress)
}

/** Placed stamps: decorative, out of the accessibility tree, never in the way of the pointer. */
export const StickerLayer = memo(function StickerLayer({ stickers, hidden }: { stickers: readonly HomeSticker[]; hidden: boolean }) {
  if (stickers.length === 0) return null
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 z-[12] ${hidden ? 'hidden' : ''}`}>
      {stickers.map((sticker) => (
        <span key={sticker.id} className="home-sticker" style={{ left: `${sticker.fx * 100}%`, top: `${sticker.fy * 100}%` }}>
          <Stamp kind={sticker.kind} size={sticker.size ?? STICKER_SIZE} rotate={sticker.rotate} />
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
 * a drag) arms a stamp for repeated placement on open board; Enter or Space drops one in the next free
 * margin slot.
 */
export const StickerTray = memo(function StickerTray({ board }: { board: StickerBoard }) {
  const { placeAt, placeInNextSlot, clear, stickers } = board
  const trayRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const pointRef = useRef({ x: 0, y: 0 })
  const frameRef = useRef(0)
  const suppressClickRef = useRef(false)
  const returnRef = useRef<Animation | null>(null)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [lifted, setLifted] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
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
      playSound('stamp')
      endGhost()
      setPickerOpen(false)
      toggleRef.current?.focus({ preventScroll: true })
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
    // Enter, Space and assistive-technology clicks place a stamp into a margin slot.
    if (event.detail === 0) {
      const placed = placeInNextSlot(kind)
      if (placed) playSound('stamp')
      announce(placed ? 'Stamp placed' : 'No room for another stamp')
      return
    }
    setArmed(kind)
    setPickerOpen(false)
    toggleRef.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const inTray = trayRef.current?.contains(document.activeElement)
      if (event.key === 'Escape' && (pickerOpen || armed)) {
        event.preventDefault()
        dragRef.current = null
        stopListening.current()
        endGhost()
        setArmed(null)
        setPickerOpen(false)
        if (inTray) toggleRef.current?.focus({ preventScroll: true })
        return
      }
      if (event.key.toLowerCase() !== 'e' || event.repeat ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]'))) return
      event.preventDefault()
      setArmed(null)
      setPickerOpen(true)
      // Wait for the picker buttons to mount before moving focus into the choices.
      window.requestAnimationFrame(() => trayRef.current?.querySelector<HTMLButtonElement>('.home-tray-stamp')?.focus({ preventScroll: true }))
    }

    function closeOnOutsideClick(event: MouseEvent) {
      if (event.target instanceof Node && !trayRef.current?.contains(event.target)) setPickerOpen(false)
    }

    window.addEventListener('keydown', onKey)
    if (pickerOpen) document.addEventListener('click', closeOnOutsideClick, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('click', closeOnOutsideClick, true)
    }
  }, [armed, endGhost, pickerOpen])

  useEffect(() => {
    const main = trayRef.current?.closest('main')
    const preview = previewRef.current
    if (!armed || !main || !preview) return
    main.setAttribute('data-home-stamping', '')
    main.setAttribute('data-no-player-cursor', '')

    interface Press {
      id: number
      x: number
      y: number
      time: number
      moved: boolean
    }

    let press: Press | null = null
    let frame = 0
    let point: { x: number; y: number } | null = null
    let touchStart: { id: number; x: number; y: number; time: number } | null = null
    let touchPreview = false

    function isBoard(target: EventTarget | null): boolean {
      return target instanceof Element && Boolean(main?.contains(target)) &&
        !trayRef.current?.contains(target) && !target.closest(CONTROL)
    }

    function draw() {
      frame = 0
      if (!preview) return
      preview.toggleAttribute('data-visible', Boolean(point))
      if (point) preview.style.transform = ghostTransform(point.x, point.y)
    }

    function show(x: number, y: number) {
      point = { x, y }
      if (!frame) frame = window.requestAnimationFrame(draw)
    }

    function hide() {
      point = null
      window.cancelAnimationFrame(frame)
      draw()
    }

    function resetGrowth() {
      preview?.removeAttribute('data-growing')
    }

    function drop(x: number, y: number, heldMs = 0) {
      if (!armed) return false
      const placed = placeAt(armed, x, y, stampSize(heldMs))
      if (placed) playSound('stamp')
      announce(placed ? 'Stamp placed' : 'No room for another stamp')
      return placed
    }

    function onMove(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      if (press?.id === event.pointerId) {
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP) {
          press.moved = true
          resetGrowth()
        }
        if (!press.moved) return
      }
      if (isBoard(event.target)) show(event.clientX, event.clientY)
      else hide()
    }

    function onDown(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      touchPreview = false
      if (event.button !== 0 || !isBoard(event.target)) return
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, moved: false }
      show(press.x, press.y)
      preview?.setAttribute('data-growing', '')
    }

    function onUp(event: PointerEvent) {
      if (press?.id !== event.pointerId) return
      const start = press
      press = null
      resetGrowth()
      if (event.type === 'pointerup' && !start.moved && isBoard(event.target) &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) <= TAP_SLOP) {
        drop(start.x, start.y, event.timeStamp - start.time)
      }
      hide()
    }

    // Hit-test raw touch coordinates so a tap beside a control is not retargeted onto it.
    function onTouchStart(event: TouchEvent) {
      const touch = event.touches[0]
      touchStart = null
      touchPreview = false
      resetGrowth()
      hide()
      if (event.touches.length !== 1 || !touch || !isBoard(document.elementFromPoint(touch.clientX, touch.clientY))) return
      touchStart = { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: event.timeStamp }
      touchPreview = true
      show(touchStart.x, touchStart.y)
      preview?.setAttribute('data-growing', '')
    }

    function cancelTouch() {
      touchStart = null
      resetGrowth()
      hide()
    }

    function onTouchMove(event: TouchEvent) {
      const touch = event.touches[0]
      if (touchStart && (event.touches.length !== 1 || !touch ||
        Math.hypot(touch.clientX - touchStart.x, touch.clientY - touchStart.y) > TAP_SLOP)) cancelTouch()
    }

    function onTouchEnd(event: TouchEvent) {
      const start = touchStart
      cancelTouch()
      const touch = event.changedTouches[0]
      if (!start || !touch || start.id !== touch.identifier ||
        Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > TAP_SLOP) return
      if (drop(start.x, start.y, event.timeStamp - start.time)) event.preventDefault()
    }

    function onLeave(event: PointerEvent) {
      // Touch emits pointerout as the finger lifts, before touchend commits the stamp.
      if (event.pointerType !== 'touch' && !event.relatedTarget) cancelPlacement()
    }

    function cancelPlacement() {
      press = null
      touchPreview = false
      cancelTouch()
    }

    function onContextMenu(event: MouseEvent) {
      if (touchPreview && isBoard(event.target)) event.preventDefault()
    }

    document.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('pointercancel', onUp, true)
    document.addEventListener('pointerout', onLeave)
    document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
    document.addEventListener('touchmove', onTouchMove, { capture: true, passive: true })
    document.addEventListener('touchend', onTouchEnd, { capture: true, passive: false })
    document.addEventListener('touchcancel', cancelTouch, true)
    document.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('blur', cancelPlacement)
    return () => {
      main.removeAttribute('data-home-stamping')
      main.removeAttribute('data-no-player-cursor')
      cancelPlacement()
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
      document.removeEventListener('pointercancel', onUp, true)
      document.removeEventListener('pointerout', onLeave)
      document.removeEventListener('touchstart', onTouchStart, true)
      document.removeEventListener('touchmove', onTouchMove, true)
      document.removeEventListener('touchend', onTouchEnd, true)
      document.removeEventListener('touchcancel', cancelTouch, true)
      document.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('blur', cancelPlacement)
    }
  }, [announce, armed, placeAt])

  return (
    <div
      ref={trayRef}
      data-stamp-avoid=""
      className="home-stamp-tool relative z-20 mt-2 md:absolute md:bottom-6 md:left-0 md:mt-0"
    >
      <div className="flex items-center gap-1 rounded-tag border border-line bg-paper p-1">
        <button
          ref={toggleRef}
          type="button"
          aria-keyshortcuts="E"
          aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? 'home-stamp-picker' : undefined}
          aria-describedby={armed ? 'home-stamp-hint' : undefined}
          onClick={() => {
            setArmed(null)
            setPickerOpen(!pickerOpen)
          }}
          className="home-stamp-toggle flex min-h-11 items-center gap-2 rounded-tag px-2 text-[14px] font-medium hover:bg-select-ice focus-visible:outline-2 focus-visible:outline-select"
          data-active={armed || pickerOpen ? '' : undefined}
        >
          <Stamp kind={armed ?? 'star'} size={24} />
          Stamps
          <kbd className="home-stamp-shortcut" aria-hidden="true">E</kbd>
        </button>
        <button
          type="button"
          onClick={() => {
            setArmed(null)
            setPickerOpen(false)
            toggleRef.current?.focus({ preventScroll: true })
            clear()
            announce('Stamps cleared')
          }}
          disabled={stickers.length === 0}
          className="min-h-11 rounded-tag px-2 text-[13px] font-medium text-ink-soft hover:bg-select-ice focus-visible:outline-2 focus-visible:outline-select disabled:cursor-default disabled:text-mute disabled:hover:bg-transparent"
        >
          Clear
        </button>
      </div>
      {pickerOpen && (
        <div id="home-stamp-picker" data-stamp-avoid="" role="group" aria-label="Choose a stamp" className="home-stamp-picker">
          {TRAY_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-label={`${KIND_LABEL[kind]} stamp`}
              title={KIND_LABEL[kind]}
              onPointerDown={(event) => startDrag(event, kind)}
              onClick={(event) => onStampClick(event, kind)}
              className="home-tray-stamp flex size-11 cursor-grab items-center justify-center rounded-tag hover:bg-select-ice focus-visible:outline-2 focus-visible:outline-select"
            >
              <Stamp kind={kind} size={30} />
            </button>
          ))}
        </div>
      )}
      {armed && (
        <p id="home-stamp-hint" className="home-stamp-hint">
          <span className="home-stamp-mouse-hint">Click to stamp · Hold to grow · Esc to finish</span>
          <span className="home-stamp-touch-hint">Tap to stamp · Hold to grow</span>
        </p>
      )}
      {armed && createPortal(
        <div ref={previewRef} aria-hidden="true" className="home-sticker-ghost home-stamp-preview" style={{ '--stamp-growth': MAX_STAMP_SIZE / STICKER_SIZE, '--stamp-grow-duration': GROW_MS + 'ms', '--stamp-grow-delay': GROW_DELAY_MS + 'ms' } as CSSProperties}>
          <Stamp kind={armed} size={STICKER_SIZE} />
        </div>,
        document.body,
      )}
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
