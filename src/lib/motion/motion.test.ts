import { afterEach, describe, expect, it, vi } from 'vitest'
import { nearestRoamingCursor, runCursorErrand } from './cursorErrand'
import { supportedEasing } from './easing'
import { onHighFive, announceHighFive } from './events'
import { flySelection } from './flySelection'
import { prefersReducedMotion } from './reducedMotion'

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('supportedEasing', () => {
  it('falls back when the browser cannot parse linear()', () => {
    vi.stubGlobal('CSS', { supports: (_property: string, value: string) => !value.startsWith('linear(') })
    expect(supportedEasing('linear(0, 0.4 50%, 1)', 'ease-out')).toBe('ease-out')
    expect(supportedEasing('cubic-bezier(0.2, 0, 0, 1)', 'ease-out')).toBe('cubic-bezier(0.2, 0, 0, 1)')
  })
})

describe('motion kit fallbacks', () => {
  it('reads the reduced-motion preference', () => {
    mockReducedMotion(true)
    expect(prefersReducedMotion()).toBe(true)
    mockReducedMotion(false)
    expect(prefersReducedMotion()).toBe(false)
  })

  it('skips the selection flight in reduced motion and leaves no overlay', async () => {
    mockReducedMotion(true)
    const box = { left: 0, top: 0, width: 10, height: 10 }
    const flight = flySelection(box, box, { duration: 300 })
    await flight.finished
    expect(document.querySelector('.fly-selection')).toBeNull()
  })

  it('still delivers the errand result immediately when motion is reduced', () => {
    mockReducedMotion(true)
    const onArrive = vi.fn()
    const onDone = vi.fn()
    runCursorErrand({ person: { name: 'TK', color: '#2454c5' }, from: { x: 0, y: 0 }, to: { x: 50, y: 50 }, onArrive, onDone })
    expect(onArrive).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.cursor-errand')).toBeNull()
  })

  it('ignores roaming cursors that have no layout', () => {
    const cursor = document.createElement('div')
    cursor.className = 'canvas-cursors__cursor'
    document.body.appendChild(cursor)
    expect(nearestRoamingCursor({ x: 0, y: 0 })).toBeNull()
  })

  it('delivers high-five contact to listeners until they unsubscribe', () => {
    const listener = vi.fn()
    const stop = onHighFive(listener)
    const partner = document.createElement('div')
    announceHighFive({ partner, at: { x: 4, y: 5 } })
    stop()
    announceHighFive({ partner, at: { x: 0, y: 0 } })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]?.[0]).toMatchObject({ partner, at: { x: 4, y: 5 } })
  })
})
