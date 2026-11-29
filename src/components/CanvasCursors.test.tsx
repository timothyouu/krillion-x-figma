import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CanvasCursors } from './CanvasCursors'

const { drawHand } = vi.hoisted(() => ({ drawHand: vi.fn(() => <svg />) }))
vi.mock('./HighFiveHand', () => ({ HighFiveHand: drawHand }))

afterEach(() => {
  vi.useRealTimers()
  drawHand.mockClear()
})

describe('CanvasCursors render work', () => {
  it('keeps roaming cursors stable through parent updates and updates only the reacting lane', () => {
    vi.useFakeTimers()
    const { container, rerender } = render(
      <CanvasCursors scene="dive" layout="compact" reaction={{ id: 'round-1', kind: 'rare', tier: 'rare' }} />,
    )
    expect(drawHand).toHaveBeenCalledTimes(2)
    drawHand.mockClear()

    for (let tick = 0; tick < 20; tick++) {
      rerender(<CanvasCursors scene="dive" layout="compact" reaction={{ id: 'round-1', kind: 'rare', tier: 'rare' }} />)
    }
    expect(drawHand).not.toHaveBeenCalled()

    rerender(<CanvasCursors scene="dive" layout="compact" reaction={{ id: 'round-2', kind: 'timeout', tier: 'no_echo' }} />)
    expect(drawHand).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-reacting="timeout"]')).not.toBeNull()
    act(() => vi.advanceTimersByTime(860))
    expect(drawHand).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-reacting]')).toBeNull()
  })
})
