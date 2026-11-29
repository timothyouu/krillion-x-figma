import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DivePrompt } from './diveMachine'
import { useCountdown } from './useCountdown'

const start = Date.parse('2026-12-08T18:00:00Z')
const prompt: DivePrompt = { round: 1, theme: 'Theme', text: 'Prompt', clockStartsAtMs: start, deadlineMs: start + 25_000 }

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the visible round timer', () => {
  it('renders no more than once per displayed second across a full 25-second window', () => {
    let renders = 0
    const { result } = renderHook(() => {
      renders++
      return useCountdown(prompt, true)
    })
    expect(result.current?.displaySeconds).toBe(25)
    const baseline = renders

    for (let i = 0; i < 250; i++) act(() => vi.advanceTimersByTime(100))

    expect(result.current).toMatchObject({ phase: 'expired', displaySeconds: 0 })
    expect(renders - baseline).toBeLessThanOrEqual(25)
  })

  it('suspends display work while hidden and catches up as soon as it becomes visible', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    const { result } = renderHook(() => useCountdown(prompt, true))
    expect(result.current?.displaySeconds).toBe(25)

    hidden.mockReturnValue(true)
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current?.displaySeconds).toBe(25)

    hidden.mockReturnValue(false)
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(result.current?.displaySeconds).toBe(15)
  })

  it('keeps numbers aligned to the deadline after resuming a partial second', () => {
    vi.setSystemTime(start + 2325)
    const { result } = renderHook(() => useCountdown(prompt, true))
    expect(result.current?.displaySeconds).toBe(23)
    act(() => vi.advanceTimersByTime(674))
    expect(result.current?.displaySeconds).toBe(23)
    act(() => vi.advanceTimersByTime(1))
    expect(result.current?.displaySeconds).toBe(22)
  })
})
