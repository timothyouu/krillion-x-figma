import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DiveCanvas } from './DiveCanvas'

const renderBoard = vi.hoisted(() => vi.fn())
vi.mock('./DescentBoard', () => ({
  DescentBoard: () => {
    renderBoard()
    return null
  },
}))

describe('DiveCanvas', () => {
  it('keeps identical countdown ticks out of the decorative board', () => {
    const props = { depthM: 300, round: 2, duration: 980, cue: 'descend-2', descending: true }
    const { rerender } = render(<DiveCanvas {...props} />)
    for (let tick = 0; tick < 3; tick++) rerender(<DiveCanvas {...props} />)
    expect(renderBoard).toHaveBeenCalledTimes(1)

    rerender(<DiveCanvas {...props} round={3} cue="descend-3" />)
    expect(renderBoard).toHaveBeenCalledTimes(2)
  })
})
