import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureSession, finishPrompt, getMyProgress, startPrompt } from '../../lib/api'
import { ApiError } from '../../lib/errors'
import type { ProgressResponse } from '../../lib/types'
import { useDive } from './useDive'

vi.mock('../../lib/api', () => ({
  ensureSession: vi.fn(),
  finishPrompt: vi.fn(),
  getMyProgress: vi.fn(),
  startPrompt: vi.fn(),
  submitAnswer: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ gameSlug: () => 'practice' }))

const start = Date.parse('2026-12-08T18:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const player: NonNullable<ProgressResponse['player']> = {
  display_name: 'Ada', figpal_slug: 'figgy', finished: false, score: 0, depth_m: 0, rounds_resolved: 0,
}
const progress: ProgressResponse = {
  server_now: iso(start),
  game: {
    slug: 'practice', status: 'open', title: 'Practice', opens_at: iso(start - 1),
    closes_at: iso(start + 60_000), max_score: 500, prompt_seconds: 25,
    round_count: 5, countdown_seconds: 3,
  },
  player,
  active_round: {
    round: 1, theme: 'Theme', text: 'Prompt', clock_starts_at: iso(start), deadline: iso(start + 25_000),
  },
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  vi.mocked(ensureSession).mockResolvedValue(undefined)
  vi.mocked(getMyProgress).mockResolvedValue({ data: progress, offsetMs: 0 })
  vi.mocked(finishPrompt).mockReturnValue(new Promise(() => {}))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('the local countdown', () => {
  it('renders one opening frame, then ticks from the configured count before requesting the prompt', async () => {
    vi.mocked(getMyProgress).mockResolvedValue({ data: { ...progress, active_round: null }, offsetMs: 0 })
    vi.mocked(startPrompt).mockReturnValue(new Promise(() => {}))
    const openingFrames: Array<number | null> = []
    const { result } = renderHook(() => {
      const dive = useDive(false)
      if (dive.state.phase === 'starting') openingFrames.push(dive.countdownLeft)
      return dive
    })
    await act(async () => {})

    expect(result.current.state.phase).toBe('between')
    act(() => result.current.start())
    expect(openingFrames).toEqual([null])
    expect(result.current.state.countdownSeconds).toBe(3)
    expect(startPrompt).not.toHaveBeenCalled()

    await act(async () => vi.advanceTimersByTimeAsync(1_000))
    expect(result.current.countdownLeft).toBe(2)
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
    expect(result.current.countdownLeft).toBe(1)
    await act(async () => vi.advanceTimersByTimeAsync(999))
    expect(startPrompt).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(result.current.countdownLeft).toBe(0)
    expect(startPrompt).toHaveBeenCalledExactlyOnceWith('practice', 1)
  })
})

describe('the server deadline scheduler', () => {
  it('arms a boundary timer, without polling the reducer, and finishes exactly at the deadline', async () => {
    const interval = vi.spyOn(window, 'setInterval')
    const { result } = renderHook(() => useDive(false))
    await act(async () => {})

    expect(result.current.state.phase).toBe('answering')
    expect(result.current.state.prompt?.deadlineMs).toBe(start + 25_000)
    expect(interval).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(24_999))
    expect(result.current.state.phase).toBe('answering')
    expect(finishPrompt).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1))
    expect(result.current.state.phase).toBe('finishing')
    expect(finishPrompt).toHaveBeenCalledExactlyOnceWith('practice', 1)
  })

  it('catches an elapsed deadline immediately when restoring a suspended page', async () => {
    const { result } = renderHook(() => useDive(false))
    await act(async () => {})

    vi.setSystemTime(start + 30_000)
    act(() => window.dispatchEvent(new Event('pageshow')))

    expect(result.current.state.phase).toBe('finishing')
    expect(finishPrompt).toHaveBeenCalledExactlyOnceWith('practice', 1)
  })
})

describe('closing the game during a dive', () => {
  it('resyncs to results when the board closes during the countdown for a new round', async () => {
    const betweenRounds: ProgressResponse = { ...progress, active_round: null }
    vi.mocked(getMyProgress)
      .mockResolvedValueOnce({ data: betweenRounds, offsetMs: 0 })
      .mockResolvedValueOnce({
        offsetMs: 0,
        data: {
          ...betweenRounds,
          game: { ...progress.game, status: 'closed' },
          player: { ...player, finished: true, rounds_resolved: 5 },
        },
      })
    vi.mocked(startPrompt).mockRejectedValueOnce(new ApiError('game_not_open'))

    const { result } = renderHook(() => useDive(false))
    await act(async () => {})
    act(() => result.current.start())
    await act(async () => vi.advanceTimersByTimeAsync(3000))

    expect(startPrompt).toHaveBeenCalledExactlyOnceWith('practice', 1)
    expect(getMyProgress).toHaveBeenCalledTimes(2)
    expect(result.current.state.phase).toBe('finished')
    expect(result.current.state.error).toBeNull()
  })

  it('restores a closed board round without requesting a new timer and finishes at the original deadline', async () => {
    vi.setSystemTime(start + 20_000)
    vi.mocked(getMyProgress).mockResolvedValueOnce({
      offsetMs: 0,
      data: { ...progress, game: { ...progress.game, status: 'closed' } },
    })
    const { result } = renderHook(() => useDive(false))
    await act(async () => {})

    expect(result.current.state.phase).toBe('answering')
    expect(result.current.state.prompt?.deadlineMs).toBe(start + 25_000)
    expect(startPrompt).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(5000))
    expect(result.current.state.phase).toBe('finishing')
    expect(finishPrompt).toHaveBeenCalledExactlyOnceWith('practice', 1)
  })
})
