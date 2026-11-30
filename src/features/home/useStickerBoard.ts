import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import type { StampKind } from '../../components/Stamp'
import {
  addSticker,
  findClearSpot,
  fromFraction,
  marginSlots,
  pickSlot,
  relativeRect,
  toFraction,
  type PlacedSticker,
  type Pt,
  type Rect,
} from './placement'

export type TrayKind = Extract<StampKind, 'star' | 'heart' | 'thumbs-up' | 'plus-one' | 'question'>
export const TRAY_KINDS: readonly TrayKind[] = ['star', 'heart', 'thumbs-up', 'plus-one', 'question']
export const STICKER_SIZE = 44
/** Matches the title block's max width: keyboard slots start outside this centered column. */
const COLUMN_WIDTH = 480
/** Anything on Home a stamp must keep clear of carries this attribute. */
export const AVOID_SELECTOR = '[data-stamp-avoid]'

export type HomeSticker = PlacedSticker<TrayKind>

export interface StickerBoard {
  stickers: HomeSticker[]
  /** Places a stamp near a viewport point. Returns false when the point is off the board or nothing is clear. */
  placeAt: (kind: TrayKind, clientX: number, clientY: number, size?: number) => boolean
  placeInNextSlot: (kind: TrayKind) => boolean
  clear: () => void
}

interface Area {
  rect: DOMRect
  width: number
  height: number
  obstacles: Rect[]
}

function measureArea(main: HTMLElement): Area {
  const rect = main.getBoundingClientRect()
  const obstacles = Array.from(main.querySelectorAll<HTMLElement>(AVOID_SELECTOR))
    .map((element) => element.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0)
    .map((box) => relativeRect(box, rect))
  return { rect, width: rect.width, height: rect.height, obstacles }
}

// A small, repeatable tilt per stamp so a row of them does not look stamped by a machine.
const tiltFor = (id: number): number => ((id * 37) % 21) - 10

let nextId = 0

/** Session-only decorative stamps on Home, stored as fractions of the main area. Never sent anywhere. */
export function useStickerBoard(mainRef: RefObject<HTMLElement | null>, paused = false): StickerBoard {
  const [stickers, setStickers] = useState<HomeSticker[]>([])

  const commit = useCallback((kind: TrayKind, point: Pt, area: Area, size = STICKER_SIZE) => {
    const id = ++nextId
    setStickers((list) => addSticker(list, { id, kind, size, rotate: tiltFor(id), ...toFraction(point, area) }))
  }, [])

  const placeAt = useCallback((kind: TrayKind, clientX: number, clientY: number, size = STICKER_SIZE) => {
    const main = mainRef.current
    if (!main) return false
    const area = measureArea(main)
    const point = { x: clientX - area.rect.left, y: clientY - area.rect.top }
    if (point.x < 0 || point.y < 0 || point.x > area.width || point.y > area.height) return false
    const spot = findClearSpot(point, area.obstacles, area, { radius: size / 2 })
    if (!spot) return false
    commit(kind, spot, area, size)
    return true
  }, [commit, mainRef])

  const placeInNextSlot = useCallback((kind: TrayKind) => {
    const main = mainRef.current
    if (!main) return false
    const area = measureArea(main)
    // Resolve each slot to where a stamp would actually land before checking it is free, so a slot
    // inside an obstacle cannot keep landing on the same pushed-out spot.
    const slots = marginSlots(area, COLUMN_WIDTH)
    const placed = stickers.map((sticker) => fromFraction(sticker, area))
    const spot = pickSlot(slots, placed, STICKER_SIZE, (slot) =>
      findClearSpot(slot, area.obstacles, area, { radius: STICKER_SIZE / 2 }),
    )
    if (!spot) return false
    commit(kind, spot, area)
    return true
  }, [commit, mainRef, stickers])

  // After a resize or layout change, push any stamp that now sits on a control back into the clear,
  // or drop it when there is no room left. Paused while the picker has replaced the layout.
  const settle = useCallback(() => {
    const main = mainRef.current
    if (!main) return
    const area = measureArea(main)
    setStickers((list) => {
      let changed = false
      const next: HomeSticker[] = []
      for (const sticker of list) {
        const point = fromFraction(sticker, area)
        const spot = findClearSpot(point, area.obstacles, area, { radius: (sticker.size ?? STICKER_SIZE) / 2 })
        if (!spot) {
          changed = true
        } else if (Math.abs(spot.x - point.x) > 0.5 || Math.abs(spot.y - point.y) > 0.5) {
          changed = true
          next.push({ ...sticker, ...toFraction(spot, area) })
        } else {
          next.push(sticker)
        }
      }
      return changed ? next : list
    })
  }, [mainRef])

  const hasStickers = stickers.length > 0
  useEffect(() => {
    const main = mainRef.current
    if (paused || !hasStickers || !main) return
    if (typeof ResizeObserver === 'undefined') {
      settle()
      return
    }

    // The first observer delivery measures the current layout, including after the picker closes.
    const observer = new ResizeObserver(settle)
    observer.observe(main)
    return () => observer.disconnect()
  }, [hasStickers, mainRef, paused, settle])

  const clear = useCallback(() => setStickers([]), [])

  return useMemo(() => ({ stickers, placeAt, placeInNextSlot, clear }), [stickers, placeAt, placeInNextSlot, clear])
}
