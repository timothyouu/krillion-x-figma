/** Pure geometry for the Home sticker tray. Coordinates are in px relative to the Home main area. */

export interface Pt {
  x: number
  y: number
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface PlacedSticker<K extends string = string> {
  id: number
  kind: K
  /** Center as a fraction of the main area's width and height. */
  fx: number
  fy: number
  rotate: number
  size?: number
}

export const MAX_STICKERS = 8
/** Clearance kept around controls and text, on top of the stamp's own radius. */
export const AVOID_PADDING = 16

export function inflate(rect: Rect, by: number): Rect {
  return { left: rect.left - by, top: rect.top - by, right: rect.right + by, bottom: rect.bottom + by }
}

function contains(rect: Rect, p: Pt): boolean {
  return p.x > rect.left && p.x < rect.right && p.y > rect.top && p.y < rect.bottom
}

function inBounds(bounds: Rect, p: Pt): boolean {
  return p.x >= bounds.left && p.x <= bounds.right && p.y >= bounds.top && p.y <= bounds.bottom
}

function isClear(p: Pt, blocked: readonly Rect[], bounds: Rect): boolean {
  return inBounds(bounds, p) && blocked.every((rect) => !contains(rect, p))
}

const clampTo = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** Points just outside each edge of a blocked rect, level with p (the cheapest escapes). */
function edgeEscapes(p: Pt, rect: Rect): Pt[] {
  const nudge = 0.5
  return [
    { x: rect.left - nudge, y: p.y },
    { x: rect.right + nudge, y: p.y },
    { x: p.x, y: rect.top - nudge },
    { x: p.x, y: rect.bottom + nudge },
  ]
}

function ringPoints(center: Pt, radius: number, steps: number): Pt[] {
  return Array.from({ length: steps }, (_, i) => {
    const angle = (i / steps) * Math.PI * 2
    return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius }
  })
}

const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)

function nearest(from: Pt, points: readonly Pt[]): Pt | null {
  let best: Pt | null = null
  for (const p of points) if (!best || distance(from, p) < distance(from, best)) best = p
  return best
}

export interface ClearOptions {
  /** Half the stamp's size: its center must stay this far from obstacles and the area's edges. */
  radius: number
  padding?: number
  /** Ring search step and reach, used when no simple edge escape is clear. */
  step?: number
  maxReach?: number
}

/**
 * Moves a drop point to the nearest spot where a stamp of `radius` keeps `padding` px clear of every
 * obstacle and stays inside the area. Returns null when no such spot exists within reach.
 */
export function findClearSpot(point: Pt, obstacles: readonly Rect[], area: { width: number; height: number }, options: ClearOptions): Pt | null {
  const { radius } = options
  const padding = options.padding ?? AVOID_PADDING
  const bounds: Rect = { left: radius, top: radius, right: area.width - radius, bottom: area.height - radius }
  if (bounds.left > bounds.right || bounds.top > bounds.bottom) return null
  const blocked = obstacles.map((rect) => inflate(rect, padding + radius))
  // A rectangle covering every possible center makes the ring search pointless. Use strict
  // comparisons because centers exactly on a padded obstacle edge are valid.
  if (blocked.some((rect) => rect.left < bounds.left && rect.top < bounds.top && rect.right > bounds.right && rect.bottom > bounds.bottom)) return null
  const start = { x: clampTo(point.x, bounds.left, bounds.right), y: clampTo(point.y, bounds.top, bounds.bottom) }
  if (isClear(start, blocked, bounds)) return start

  // Escape across the edges of the boxes that cover the point, clamped back into the area.
  const escapes = blocked
    .flatMap((rect) => edgeEscapes(start, rect))
    .map((p) => ({ x: clampTo(p.x, bounds.left, bounds.right), y: clampTo(p.y, bounds.top, bounds.bottom) }))
    .filter((p) => isClear(p, blocked, bounds))
  const direct = nearest(start, escapes)
  if (direct) return direct

  const step = options.step ?? 12
  const maxReach = options.maxReach ?? Math.max(area.width, area.height)
  for (let reach = step; reach <= maxReach; reach += step) {
    const ring = ringPoints(start, reach, Math.max(12, Math.round(reach / 6))).filter((p) => isClear(p, blocked, bounds))
    const found = nearest(start, ring)
    if (found) return found
  }
  return null
}

/**
 * Keyboard placement: the first preset slot with no placed stamp within `minGap` px. When every slot
 * is taken, cycles through them by how many stamps exist so new stamps still spread out.
 */
export function pickSlot(
  slots: readonly Pt[],
  placed: readonly Pt[],
  minGap: number,
  resolve: (slot: Pt) => Pt | null,
): Pt | null {
  const occupied: Pt[] = []
  for (const slot of slots) {
    const point = resolve(slot)
    if (!point) continue
    if (placed.every((p) => distance(point, p) >= minGap)) return point
    occupied.push(point)
  }
  return occupied.length ? occupied[placed.length % occupied.length] ?? null : null
}

/** Preset margin slots, alternating left and right of the centered column, top to bottom. */
export function marginSlots(area: { width: number; height: number }, columnWidth: number): Pt[] {
  const margin = Math.max(0, (area.width - columnWidth) / 2)
  const leftX = margin > 0 ? margin * 0.5 : area.width * 0.12
  const rightX = margin > 0 ? area.width - margin * 0.5 : area.width * 0.88
  const rows = [0.3, 0.48, 0.64, 0.8]
  return rows.flatMap((fy, i) => {
    const y = area.height * fy
    const swing = i % 2 === 0 ? -0.18 : 0.18
    return [
      { x: leftX + margin * swing * 0.5, y },
      { x: rightX - margin * swing * 0.5, y },
    ]
  })
}

/** Adds a sticker, dropping the oldest once there are more than `max`. */
export function addSticker<K extends string>(list: readonly PlacedSticker<K>[], next: PlacedSticker<K>, max = MAX_STICKERS): PlacedSticker<K>[] {
  const all = [...list, next]
  return all.slice(Math.max(0, all.length - max))
}

export function toFraction(p: Pt, area: { width: number; height: number }): { fx: number; fy: number } {
  return { fx: area.width ? p.x / area.width : 0, fy: area.height ? p.y / area.height : 0 }
}

export function fromFraction(s: { fx: number; fy: number }, area: { width: number; height: number }): Pt {
  return { x: s.fx * area.width, y: s.fy * area.height }
}

/** A DOMRect-like box translated into the area's coordinate space. */
export function relativeRect(rect: { left: number; top: number; right: number; bottom: number }, origin: { left: number; top: number }): Rect {
  return { left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top }
}
