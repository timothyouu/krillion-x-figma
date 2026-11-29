import { describe, expect, it, vi } from 'vitest'
import {
  addSticker,
  findClearSpot,
  fromFraction,
  inflate,
  marginSlots,
  pickSlot,
  relativeRect,
  toFraction,
  type PlacedSticker,
  type Pt,
  type Rect,
} from './placement'

const area = { width: 1000, height: 800 }
const radius = 20

function clearOf(p: Pt, rect: Rect, by: number): boolean {
  const r = inflate(rect, by)
  return p.x <= r.left || p.x >= r.right || p.y <= r.top || p.y >= r.bottom
}

describe('findClearSpot', () => {
  it('keeps a point that is already clear', () => {
    expect(findClearSpot({ x: 100, y: 100 }, [], area, { radius })).toEqual({ x: 100, y: 100 })
  })

  it('clamps a point near the edge so the whole stamp stays inside', () => {
    expect(findClearSpot({ x: 2, y: 795 }, [], area, { radius })).toEqual({ x: 20, y: 780 })
  })

  it('pushes a drop on a control to the nearest edge, keeping padding plus radius', () => {
    const button: Rect = { left: 400, top: 380, right: 600, bottom: 420 }
    const spot = findClearSpot({ x: 420, y: 400 }, [button], area, { radius, padding: 16 })
    expect(spot).not.toBeNull()
    expect(clearOf(spot!, button, 16 + radius - 0.01)).toBe(true)
    // Nearest escape is out the left side, level with the drop.
    expect(spot!.y).toBe(400)
    expect(spot!.x).toBeCloseTo(400 - 36 - 0.5)
  })

  it('escapes overlapping obstacles and lands clear of all of them', () => {
    const obstacles: Rect[] = [
      { left: 300, top: 300, right: 700, bottom: 360 },
      { left: 300, top: 340, right: 700, bottom: 500 },
      { left: 250, top: 280, right: 330, bottom: 520 },
    ]
    const spot = findClearSpot({ x: 500, y: 350 }, obstacles, area, { radius })
    expect(spot).not.toBeNull()
    for (const rect of obstacles) expect(clearOf(spot!, rect, 16 + radius - 0.01)).toBe(true)
  })

  it('uses the ring search when every straight escape is blocked', () => {
    // A plus shape: each straight escape out of the center box lands in one of the arms.
    const obstacles: Rect[] = [
      { left: 400, top: 300, right: 600, bottom: 500 },
      { left: 0, top: 350, right: 400, bottom: 450 },
      { left: 600, top: 350, right: 1000, bottom: 450 },
      { left: 450, top: 0, right: 550, bottom: 300 },
      { left: 450, top: 500, right: 550, bottom: 800 },
    ]
    const start = { x: 500, y: 400 }
    const spot = findClearSpot(start, obstacles, area, { radius: 4, padding: 2 })
    expect(spot).not.toBeNull()
    for (const rect of obstacles) expect(clearOf(spot!, rect, 6 - 0.01)).toBe(true)
    // It lands diagonally off a corner of the center box, not on an arm.
    expect(Math.abs(spot!.x - start.x)).toBeGreaterThan(100)
    expect(Math.abs(spot!.y - start.y)).toBeGreaterThan(50)
  })

  it('returns null when nothing is clear', () => {
    const everything: Rect = { left: 0, top: 0, right: 1000, bottom: 800 }
    const projectRing = vi.spyOn(Math, 'sin')
    try {
      expect(findClearSpot({ x: 500, y: 400 }, [everything], area, { radius })).toBeNull()
      expect(projectRing).not.toHaveBeenCalled()
    } finally {
      projectRing.mockRestore()
    }
  })

  it('returns null when the area is smaller than the stamp', () => {
    expect(findClearSpot({ x: 5, y: 5 }, [], { width: 10, height: 10 }, { radius })).toBeNull()
  })
})

describe('pickSlot', () => {
  const slots: Pt[] = [{ x: 50, y: 100 }, { x: 950, y: 100 }, { x: 50, y: 300 }]
  const identity = (slot: Pt) => slot

  it('stops resolving keyboard slots as soon as it finds the first free position', () => {
    const candidates = marginSlots(area, 480)
    const resolve = vi.fn(identity)
    expect(pickSlot(candidates, [], 40, resolve)).toBe(candidates[0])
    expect(resolve).toHaveBeenCalledTimes(1)
  })

  it('checks the resolved point and skips blocked and occupied slots', () => {
    const resolve = vi.fn((slot: Pt) => slot === slots[0] ? null : slot === slots[1] ? { x: 55, y: 105 } : slot)
    expect(pickSlot(slots, [{ x: 55, y: 105 }], 40, resolve)).toBe(slots[2])
    expect(resolve).toHaveBeenCalledTimes(3)
  })

  it('cycles through resolved slots when every position is taken', () => {
    const placed = slots.map((s) => ({ ...s }))
    expect(pickSlot(slots, placed, 40, identity)).toBe(slots[0])
    expect(pickSlot(slots, [...placed, { x: 0, y: 0 }], 40, identity)).toBe(slots[1])
    expect(pickSlot(slots, placed, 40, (slot) => slot === slots[0] ? null : slot)).toBe(slots[2])
  })

  it('returns null when every slot is blocked or there are no slots', () => {
    expect(pickSlot(slots, [], 40, () => null)).toBe(null)
    expect(pickSlot([], [], 40, identity)).toBe(null)
  })
})

describe('marginSlots', () => {
  it('puts slots outside the centered column', () => {
    const slots = marginSlots({ width: 1280, height: 800 }, 480)
    const columnLeft = (1280 - 480) / 2
    const columnRight = columnLeft + 480
    expect(slots.length).toBe(8)
    for (const slot of slots) expect(slot.x < columnLeft || slot.x > columnRight).toBe(true)
  })

  it('falls back to the area edges when there is no margin', () => {
    const slots = marginSlots({ width: 375, height: 700 }, 420)
    expect(slots.every((s) => s.x > 0 && s.x < 375)).toBe(true)
  })
})

describe('addSticker', () => {
  const make = (id: number): PlacedSticker => ({ id, kind: 'star', fx: 0, fy: 0, rotate: 0 })

  it('appends while under the limit', () => {
    expect(addSticker([make(1)], make(2)).map((s) => s.id)).toEqual([1, 2])
  })

  it('drops the oldest past the limit', () => {
    const eight = Array.from({ length: 8 }, (_, i) => make(i + 1))
    expect(addSticker(eight, make(9)).map((s) => s.id)).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
  })
})

describe('fractions', () => {
  it('round-trips through fractions of the area', () => {
    const f = toFraction({ x: 250, y: 200 }, area)
    expect(f).toEqual({ fx: 0.25, fy: 0.25 })
    expect(fromFraction(f, { width: 2000, height: 400 })).toEqual({ x: 500, y: 100 })
  })

  it('guards a zero-size area', () => {
    expect(toFraction({ x: 5, y: 5 }, { width: 0, height: 0 })).toEqual({ fx: 0, fy: 0 })
  })

  it('translates a viewport rect into area space', () => {
    expect(relativeRect({ left: 110, top: 220, right: 150, bottom: 260 }, { left: 100, top: 200 })).toEqual({ left: 10, top: 20, right: 50, bottom: 60 })
  })
})
