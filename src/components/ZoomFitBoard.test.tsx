import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toRoundEntry } from '../features/results/roundEntry'
import type { ResultsRound } from '../lib/types'
import { ZoomFitBoard } from './ZoomFitBoard'

const { renderStamp } = vi.hoisted(() => ({ renderStamp: vi.fn<(size: number) => void>() }))
vi.mock('./Stamp', () => ({
  Stamp: ({ size }: { size: number }) => {
    renderStamp(size)
    return null
  },
}))

const rounds: ResultsRound[] = [1, 2, 3, 4, 5].map((round) => ({
  round,
  theme: `Theme ${round}`,
  prompt: `Prompt text ${round}`,
  accepted: round !== 3,
  tier: round !== 3 ? 'rare' : null,
  answer: round !== 3 ? `Answer ${round}` : null,
  your_input: round === 2 ? 'answr 2' : round !== 3 ? `Answer ${round}` : 'late',
  points: round !== 3 ? 60 : 0,
  depth_m: round !== 3 ? 600 : 0,
}))
const entries = rounds.map(toRoundEntry)

function Harness() {
  const [selected, setSelected] = useState<number | null>(null)
  return <ZoomFitBoard entries={entries} selectedRound={selected} onSelectRound={setSelected} surfacing={false} panelId="panel" />
}

const frame = (round: number) => screen.getByRole('button', { name: new RegExp(`^P${round} · Theme ${round}`) })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ZoomFitBoard', () => {
  it('uses the observed viewport size without synchronously reading layout', () => {
    const callbacks: Array<(entries: Pick<ResizeObserverEntry, 'contentRect'>[]) => void> = []
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: Pick<ResizeObserverEntry, 'contentRect'>[]) => void) {
        callbacks.push(callback)
      }
      observe() {}
      disconnect = disconnect
    })
    const widthRead = vi.spyOn(Element.prototype, 'clientWidth', 'get')
    const heightRead = vi.spyOn(Element.prototype, 'clientHeight', 'get')
    try {
      const { container, unmount } = render(<Harness />)
      const board = container.querySelector<HTMLElement>('.zoom-board')!
      expect(board.style.visibility).toBe('hidden')
      expect(board.querySelectorAll('.zoom-frame')).toHaveLength(0)
      expect(widthRead).not.toHaveBeenCalled()
      expect(heightRead).not.toHaveBeenCalled()

      const observe = callbacks[0]
      if (!observe) throw new Error('The board did not observe the viewport')
      act(() => observe([{ contentRect: new DOMRect(0, 0, 468, 547) }]))
      expect(board.style.visibility).toBe('')
      expect(board.querySelectorAll('.zoom-frame')).toHaveLength(5)
      const beforeResize = board.style.transform
      act(() => observe([{ contentRect: new DOMRect(0, 0, 320, 547) }]))
      expect(board.style.transform).not.toBe(beforeResize)
      unmount()
      expect(disconnect).toHaveBeenCalledOnce()
    } finally {
      widthRead.mockRestore()
      heightRead.mockRestore()
    }
  })

  it('opens a frame entry, follows arrows, and Escape returns focus to the open frame', () => {
    render(<Harness />)
    fireEvent.click(frame(2))
    expect(frame(2)).toHaveAttribute('aria-expanded', 'true')
    expect(frame(2)).toHaveAttribute('aria-controls', 'panel')
    const panel = screen.getByRole('region', { name: 'Pan log entry' })
    expect(panel).toHaveTextContent('Answer 2')
    expect(panel).toHaveTextContent('Autocorrected from “answr 2”')

    fireEvent.keyDown(frame(2), { key: 'ArrowDown' })
    expect(frame(3)).toHaveFocus()
    expect(frame(3)).toHaveAttribute('aria-expanded', 'true')
    expect(panel).toHaveTextContent('nothing landed')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(frame(3)).toHaveAttribute('aria-expanded', 'false')
    expect(frame(3)).toHaveFocus()
    expect(panel).toHaveTextContent('Select a frame')
  })

  it('replay plays, pauses and skips back to the overview', () => {
    vi.useFakeTimers()
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    expect(screen.getByRole('button', { name: 'Replay round 1' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('region', { name: 'Pan log entry' })).toHaveTextContent('Answer 1')

    // zoom 450 + rare drop + hold 900 moves on to round 2.
    for (const ms of [450, 1065, 900]) act(() => vi.advanceTimersByTime(ms + 5))
    expect(screen.getByRole('button', { name: 'Replay round 2' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Pause replay' }))
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.getByRole('button', { name: 'Replay round 2' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Replay round 4' }))
    expect(screen.getByRole('button', { name: 'Replay round 4' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByRole('button', { name: 'Play replay' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Pan log entry' })).toHaveTextContent('Select a frame')
  })

  it('skips the unchanged board and entry artwork on replay phase and pause updates', () => {
    vi.useFakeTimers()
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    expect(frame(1)).toHaveAttribute('tabindex', '0')
    expect(frame(2)).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('region', { name: 'Pan log entry' })).toHaveTextContent('Answer 1')

    renderStamp.mockClear()
    // Round 1 remains selected through the camera settling, the drop and the hold.
    act(() => vi.advanceTimersByTime(455))
    fireEvent.click(screen.getByRole('button', { name: 'Pause replay' }))
    fireEvent.click(screen.getByRole('button', { name: 'Resume replay' }))
    act(() => vi.advanceTimersByTime(1070))

    expect(screen.getByRole('button', { name: 'Replay round 1' })).toHaveAttribute('aria-pressed', 'true')
    const boardAndEntryRenders = renderStamp.mock.calls.filter(([size]) => size === 46 || size === 56)
    expect(boardAndEntryRenders).toHaveLength(0)

    act(() => vi.advanceTimersByTime(905))
    expect(frame(2)).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('region', { name: 'Pan log entry' })).toHaveTextContent('Answer 2')
  })

  it('opening an entry stops the replay', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    fireEvent.click(frame(5))
    expect(screen.getByRole('button', { name: 'Play replay' })).toBeInTheDocument()
    expect(frame(5)).toHaveAttribute('aria-expanded', 'true')
  })
})
