import { Profiler } from 'react'
import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LEADERBOARD_HIDDEN_POLL_MS, LEADERBOARD_POLL_MS } from '../../features/leaderboard/useLeaderboard'
import { getLeaderboard } from '../../lib/api'
import type { LeaderboardResponse, LeaderboardRow } from '../../lib/types'
import { LeaderboardRoute } from './LeaderboardRoute'

vi.mock('../../lib/api', () => ({ getLeaderboard: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ gameSlug: () => 'practice' }))

const { renderAvatar } = vi.hoisted(() => ({ renderAvatar: vi.fn() }))
vi.mock('../../components/FigPalAvatar', () => ({
  FigPalAvatar: () => { renderAvatar(); return null },
}))

function board(poll: number, updateScore = false, count = 25): LeaderboardResponse {
  const rows: LeaderboardRow[] = Array.from({ length: 25 }, (_, index) => ({
    row_id: String(index),
    rank: index + 1,
    display_name: `Diver ${index + 1}`,
    figpal_slug: 'figgy',
    score: 100 - index + Number(updateScore && index === 9),
    depth_m: 1000 - 10 * index + Number(updateScore && index === 9) * 10,
    rounds_done: 5,
    finished: true,
  }))
  return { server_now: String(poll), total_players: count, finished: 25, diving: count - 25, rows, me: null }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('Leaderboard render and layout budget', () => {
  it('keeps the 15-second hidden cadence and refreshes immediately when visible', async () => {
    vi.useFakeTimers()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    vi.mocked(getLeaderboard).mockImplementation(async () => board(1))

    render(<MemoryRouter><LeaderboardRoute /></MemoryRouter>)
    await act(async () => {})
    expect(getLeaderboard).toHaveBeenCalledTimes(1)

    await act(async () => vi.advanceTimersByTimeAsync(LEADERBOARD_HIDDEN_POLL_MS - 1))
    expect(getLeaderboard).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(getLeaderboard).toHaveBeenCalledTimes(2)

    visibility.mockReturnValue('visible')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(getLeaderboard).toHaveBeenCalledTimes(3)
    await act(async () => vi.advanceTimersByTimeAsync(LEADERBOARD_POLL_MS - 1))
    expect(getLeaderboard).toHaveBeenCalledTimes(3)
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(getLeaderboard).toHaveBeenCalledTimes(4)
  })

  it('polls on schedule without committing or reading geometry for an unchanged board', async () => {
    vi.useFakeTimers()
    const onRender = vi.fn()
    const layouts = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get')
    vi.mocked(getLeaderboard)
      .mockResolvedValueOnce(board(1))
      .mockResolvedValueOnce(board(2))
      .mockResolvedValueOnce(board(3, false, 26))
      .mockResolvedValueOnce(board(4, true))

    render(
      <Profiler id="board" onRender={onRender}>
        <MemoryRouter><LeaderboardRoute /></MemoryRouter>
      </Profiler>,
    )
    await act(async () => {})
    expect(screen.getAllByRole('listitem')).toHaveLength(25)
    expect(renderAvatar).toHaveBeenCalledTimes(25)
    expect(layouts).toHaveBeenCalledTimes(25)
    const firstCommits = onRender.mock.calls.length

    await act(async () => vi.advanceTimersByTimeAsync(LEADERBOARD_POLL_MS))
    expect(getLeaderboard).toHaveBeenCalledTimes(2)
    expect(onRender).toHaveBeenCalledTimes(firstCommits)
    expect(renderAvatar).toHaveBeenCalledTimes(25)
    expect(layouts).toHaveBeenCalledTimes(25)

    await act(async () => vi.advanceTimersByTimeAsync(LEADERBOARD_POLL_MS))
    expect(screen.getByText('26')).toBeInTheDocument()
    expect(renderAvatar).toHaveBeenCalledTimes(25)
    expect(layouts).toHaveBeenCalledTimes(25)

    await act(async () => vi.advanceTimersByTimeAsync(LEADERBOARD_POLL_MS))
    expect(getLeaderboard).toHaveBeenCalledTimes(4)
    expect(within(screen.getAllByRole('listitem')[9]!).getByText('92')).toBeInTheDocument()
    expect(renderAvatar).toHaveBeenCalledTimes(26)
  })
})
