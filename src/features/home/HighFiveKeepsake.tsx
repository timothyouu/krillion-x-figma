import { useEffect, useState, type RefObject } from 'react'
import { Stamp } from '../../components/Stamp'
import { runCursorErrand, type ErrandPerson, type Point } from '../../lib/motion/cursorErrand'
import { onHighFive } from '../../lib/motion/events'
import './home-motion.css'
import { HANDOFF_ART_CLASS } from './useFigPalHandoff'

/** Wait for the merged palms to shrink back under each cursor before the errand leaves. */
const AFTER_CONTACT_MS = 480
/** Pinned for about 2.6 s, then a 300 ms fade (home-keepsake-fade). */
const KEEPSAKE_MS = 2900
const STAR_SIZE = 28

interface Keepsake {
  id: number
  /** Center, relative to the Home main area. */
  x: number
  y: number
}

function personOf(partner: HTMLElement): ErrandPerson {
  const name = partner.querySelector('.canvas-cursors__name')?.textContent?.trim() || 'Crew'
  return { name, color: partner.style.color || '#5238a2' }
}

/** Just beside the FigPal's shoulder, on whichever side has room. */
function pinPoint(art: DOMRect): Point {
  const y = art.top + art.height * 0.28
  const right = art.right + 12
  return right + STAR_SIZE < window.innerWidth ? { x: right, y } : { x: art.left - 12, y }
}

interface KeepsakeOptions {
  enabled: boolean
  mainRef: RefObject<HTMLElement | null>
  stageRef: RefObject<HTMLElement | null>
}

let nextId = 0

/**
 * After a real high five on Home, the crew member you slapped flies over and pins a small star
 * beside your FigPal. One at a time; a new high five replaces it.
 */
export function useHighFiveKeepsake({ enabled, mainRef, stageRef }: KeepsakeOptions): Keepsake | null {
  const [keepsake, setKeepsake] = useState<Keepsake | null>(null)

  useEffect(() => {
    if (!enabled) return
    let startTimer = 0
    let removeTimer = 0
    let cancelErrand: () => void = () => {}

    const reset = () => {
      window.clearTimeout(startTimer)
      window.clearTimeout(removeTimer)
      cancelErrand()
      cancelErrand = () => {}
      setKeepsake(null)
    }

    const pin = (id: number, at: Point) => {
      const main = mainRef.current
      if (!main) return
      const origin = main.getBoundingClientRect()
      setKeepsake({ id, x: at.x - origin.left, y: at.y - origin.top })
      removeTimer = window.setTimeout(() => setKeepsake((current) => (current?.id === id ? null : current)), KEEPSAKE_MS)
    }

    const start = (partner: HTMLElement) => {
      const art = stageRef.current?.querySelector(`.${HANDOFF_ART_CLASS}`)?.getBoundingClientRect()
      const seat = partner.getBoundingClientRect()
      if (!art?.width || !partner.isConnected || !seat.width) return
      const id = ++nextId
      const to = pinPoint(art)
      cancelErrand = runCursorErrand({
        person: personOf(partner),
        from: { x: seat.left + 2, y: seat.top + 2 },
        to,
        borrow: partner,
        gesture: 'pin',
        onArrive: () => pin(id, to),
      })
    }

    const off = onHighFive(({ partner }) => {
      reset()
      startTimer = window.setTimeout(() => start(partner), AFTER_CONTACT_MS)
    })
    return () => {
      off()
      reset()
    }
  }, [enabled, mainRef, stageRef])

  return enabled ? keepsake : null
}

export function HighFiveKeepsakeStar({ keepsake }: { keepsake: Keepsake | null }) {
  if (!keepsake) return null
  return (
    <span key={keepsake.id} aria-hidden="true" className="home-keepsake" style={{ left: keepsake.x, top: keepsake.y }}>
      <Stamp kind="star" size={STAR_SIZE} rotate={-8} press />
    </span>
  )
}
