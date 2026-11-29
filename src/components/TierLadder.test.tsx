import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sinkDurationMs } from '../features/dive/diveMotion'
import { RARE_ERRAND_AFTER_LAND_MS } from '../features/dive/useRevealErrands'
import { Stamp } from './Stamp'
import { TierLadder } from './TierLadder'

vi.mock(import('./Stamp'), async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, Stamp: vi.fn(actual.Stamp) }
})

describe('TierLadder corner stamp', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps the crew stamp hidden until the errand presses it after landing', () => {
    vi.useFakeTimers()
    render(<TierLadder tier="rare" chipText="ANSWER" figpalSlug="figgy" cornerStamp round={2} />)
    const stamp = screen.getByTestId('corner-stamp')
    expect(stamp).not.toHaveAttribute('data-stamped')
    act(() => {
      vi.advanceTimersByTime(sinkDurationMs('rare') + RARE_ERRAND_AFTER_LAND_MS - 1)
    })
    expect(stamp).not.toHaveAttribute('data-stamped')
    // jsdom has no WAAPI, so the errand arrives at once, as it does in reduced motion.
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(stamp).toHaveAttribute('data-stamped')
  })

  it('stops a pending stamp when panning without rerendering the tier artwork', () => {
    vi.useFakeTimers()
    const props = { tier: 'rare' as const, chipText: 'ANSWER', figpalSlug: 'figgy', cornerStamp: true }
    vi.mocked(Stamp).mockClear()
    const { rerender } = render(<TierLadder {...props} />)
    expect(Stamp).toHaveBeenCalled()
    const stamp = screen.getByTestId('corner-stamp')
    vi.mocked(Stamp).mockClear()

    rerender(<TierLadder {...props} exiting />)
    expect(Stamp).not.toHaveBeenCalled()
    expect(screen.getByTestId('corner-stamp')).toBe(stamp)
    act(() => vi.advanceTimersByTime(sinkDurationMs('rare') + RARE_ERRAND_AFTER_LAND_MS))
    expect(stamp).not.toHaveAttribute('data-stamped')
  })

  it('renders no corner stamp for an ordinary landing or a miss', () => {
    const { rerender } = render(<TierLadder tier="uncommon" chipText="ANSWER" figpalSlug="figgy" />)
    expect(screen.queryByTestId('corner-stamp')).toBeNull()
    rerender(<TierLadder tier={null} chipText="nothing landed" figpalSlug="figgy" cornerStamp />)
    expect(screen.queryByTestId('corner-stamp')).toBeNull()
  })
})
